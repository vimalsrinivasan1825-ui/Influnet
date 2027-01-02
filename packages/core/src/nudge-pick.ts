/**
 * Chooses the one reminder a person gets today, or says why they get none.
 *
 * Pure: the facts come from `notify_people()` (migration 285), the settings from the
 * console. The dry run, the real run and the tests all call this same function, so what
 * the team is shown is what is sent.
 *
 *   1. The first one goes out in the hour this person usually first opens Influnet: 6 for
 *      one, 11 for another. Only between from_hour and until_hour in India.
 *   2. By their evening a second, different one, also when they have been here (2027-01-01).
 *      Never a third. Somebody who was here sees nothing about coming back.
 *   3. A broadcast since 6 AM or a live notice today means no reminder today.
 *   4. Someone or something waiting comes first. The rest takes turns, and what this person
 *      has answered before goes ahead.
 *   5. Days of silence change the plan (nudgePace): five days of asking twice, then another
 *      time of day, then we say we will send fewer, and do.
 *   6. A small group gets nothing, so the console can show whether reminders help. Reminders
 *      can also start with a share of real people: the rest are written down the same way.
 */
import { morningPlan, nudgeMessage, type NudgeDetail, type NudgeMessage, type NudgeWords } from './nudges';
import { projectMoment, type MomentProject } from './project-moment';

export type NudgeMode = 'off' | 'test' | 'everyone';
export type NudgeChannel = 'push' | 'email' | 'whatsapp' | 'app';

export interface NudgeOption { reason: string; subject: string | null; detail: NudgeDetail }
/** Newest first. `answered`: tapped, came back within 2 hours, or did the thing. */
export interface NudgePast { reason: string; subject: string | null; day: string; answered: boolean; by_hand: boolean; /** Written down, never sent. */ held?: boolean }

export interface NudgePerson {
  id: string;
  name: string | null;
  test: boolean;
  opted_out: boolean;
  suspended: boolean;
  joined_at: string;
  last_active_at: string | null;
  /** The hour they usually first open Influnet. */
  usual_hour: number | null;
  /** The evening hour they are most often here. */
  evening_hour: number | null;
  /** push_reach(): only 'on' can be reached by push. */
  reach: string;
  /** A confirmed address that never bounced or complained. */
  email_ok: boolean;
  /** Email choices they turned off. */
  email_off: string[];
  last_email_on: string | null;
  /** When reminders went out to them today, oldest first. */
  sent_today: string[];
  /** A broadcast (from 6 AM on) or a live notice reached them today. */
  heard_today: boolean;
  history: NudgePast[];
  options: NudgeOption[];
}

export interface NudgeRules {
  mode: NudgeMode;
  email_mode: NudgeMode;
  from_hour: number;
  until_hour: number;
  /** For people whose own hour is not known yet. */
  usual_hour: number;
  /** Reminders to one person in a day, at most: 1 or 2. */
  per_day: number;
  holdout_percent: number;
  /** Of every 100 real people, how many get reminders. 100: all of them. */
  share_percent: number;
  /** Real people picked by name: always in the share, never held back. */
  chosen: string[];
  email_gap_days: number;
  /** Reminder emails still allowed today. */
  email_left: number;
  /** A broadcast goes out later today, so only what is waiting is sent. */
  broadcast_later: boolean;
  /** Per message. A message that is not here is off. */
  messages: Record<string, { mode: NudgeMode; words?: NudgeWords | null }>;
}

export interface NudgePick {
  reason: string;
  subject: string | null;
  detail: NudgeDetail;
  variant: number;
  channel: NudgeChannel;
  /** 1: the first of the day. 2: the one in their evening. */
  slot: 1 | 2;
  /** In the group that gets nothing: written down, not sent. */
  held: boolean;
}
export type NudgeDecision = { pick: NudgePick; why: string } | { pick: null; why: string };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const IST = 5.5 * HOUR;
export const istDay = (at: number | string | Date) => new Date(new Date(at).getTime() + IST).toISOString().slice(0, 10);
export const istHour = (at: number | string | Date) => new Date(new Date(at).getTime() + IST).getUTCHours();
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

const covers = (mode: NudgeMode | undefined, test: boolean) => mode === 'everyone' || (mode === 'test' && test);

/** 0 to 99, always the same for one person. FNV-1a. */
export function nudgeBucket(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return h % 100;
}
/** Test accounts are never held back: they exist to receive things. */
export const isHeldBack = (p: Pick<NudgePerson, 'id' | 'test'>, percent: number) => !p.test && nudgeBucket(p.id) < percent;

/**
 * Real people reminders have not reached yet. Counted from the other end than isHeldBack,
 * so raising the share only adds people and the comparison group is the last to be let in.
 */
export const isOutsideShare = (p: Pick<NudgePerson, 'id' | 'test'>, share: number) => !p.test && nudgeBucket(p.id) < 100 - share;

type ShareRules = Pick<NudgeRules, 'holdout_percent' | 'share_percent' | 'chosen'>;
const notYet = (p: Pick<NudgePerson, 'id' | 'test'>, r: ShareRules) => !r.chosen.includes(p.id) && isOutsideShare(p, r.share_percent);
const getsNothing = (p: Pick<NudgePerson, 'id' | 'test'>, r: ShareRules) =>
  !r.chosen.includes(p.id) && (isHeldBack(p, r.holdout_percent) || isOutsideShare(p, r.share_percent));
/**
 * A brand is waiting for this person's answer. Trying reminders on a few people first must
 * never hide that, so it goes to everyone the switches cover (the owner, 2027-01-02, after a
 * creator was never reminded of a real request). The same for a business that has not sent its
 * first request: the trial's people are all creators, so no business heard anything.
 */
const ALWAYS = new Set(['request', 'first_request']);
/** Nobody ignored a message they never got, so it does not count once they are let in. */
const withoutHeld = <T extends Pick<NudgePerson, 'history'>>(p: T): T => ({ ...p, history: p.history.filter((h) => !h.held) });

const lastSeen = (p: Pick<NudgePerson, 'last_active_at' | 'joined_at'>) => istDay(p.last_active_at ?? p.joined_at);

/** Earlier days on which we reminded them and they have not opened Influnet since. */
export function nudgeQuietDays(p: Pick<NudgePerson, 'history' | 'last_active_at' | 'joined_at'>, today: string): number {
  const seen = lastSeen(p);
  return new Set(p.history.filter((h) => !h.by_hand && h.day > seen && h.day < today).map((h) => h.day)).size;
}

export interface NudgePace {
  /** A second one the same day. */
  twice: boolean;
  /** Try their evening instead of their usual hour. */
  evening: boolean;
  /** Days between reminders. */
  gap: number;
  why: string;
}

/** What days of silence change. More at first, and never for ever: people who are asked too long turn notifications off. */
export function nudgePace(quiet: number): NudgePace {
  if (quiet < 5) return { twice: true, evening: false, gap: 1, why: quiet ? `Quiet for ${quiet} reminder day${quiet === 1 ? '' : 's'}: twice a day` : 'Normal: up to two a day' };
  if (quiet < 10) return { twice: false, evening: true, gap: 1, why: `Quiet for ${quiet} reminder days: trying the evening` };
  return { twice: false, evening: true, gap: quiet < 15 ? 3 : 7, why: `Quiet for ${quiet} reminder days: every ${quiet < 15 ? '3 days' : 'week'}` };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
const EVENING = 19;
/** Hours between the first and the second. */
const APART = 5;
/** Left alone this long after they used Influnet. Less when a person is waiting for them. */
const REST = 3;
const REST_WAITING = 1;
/** These ask people to open Influnet, so they are untrue once they have today. */
const COME_BACK = ['away', 'streak', 'streak_tonight', 'star', 'quieter'];

/** The hour this person's first reminder may go out from. */
export const nudgeHour = (p: Pick<NudgePerson, 'usual_hour'>, r: Pick<NudgeRules, 'from_hour' | 'until_hour' | 'usual_hour'>) =>
  clamp(p.usual_hour ?? r.usual_hour, r.from_hour, r.until_hour - 1);
/** And the second. */
export const nudgeEvening = (p: Pick<NudgePerson, 'evening_hour'>, r: Pick<NudgeRules, 'from_hour' | 'until_hour'>) =>
  clamp(p.evening_hour ?? EVENING, r.from_hour, r.until_hour - 1);

/** When this person hears from us, in words for the console. */
export function nudgeWhen(person: NudgePerson, r: NudgeRules, now: number | Date = Date.now()): string {
  const p = getsNothing(person, r) ? person : withoutHeld(person);
  const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const pace = nudgePace(nudgeQuietDays(p, istDay(now)));
  const evening = nudgeEvening(p, r);
  const first = pace.evening ? Math.max(nudgeHour(p, r), evening) : nudgeHour(p, r);
  const second = pace.twice && r.per_day > 1 && evening - first >= APART ? `, again at ${clock(evening)}` : '';
  return `${clock(first)}${p.usual_hour == null ? ' (their hour is not known yet)' : ''}${second}${pace.gap > 1 ? `, every ${pace.gap} days` : ''}`;
}

/** How often this person answers this kind of message, 0 to 1. A half when we do not know. */
export function nudgePull(history: NudgePast[], group: NudgeMessage['group']): number {
  const same = history.filter((h) => !h.by_hand && nudgeMessage(h.reason)?.group === group);
  return (same.filter((h) => h.answered).length + 1) / (same.length + 2);
}

/** It said this, itself or as the thing in a good morning. */
const said = (h: NudgePast, key: string) => h.reason === key || (h.reason === 'morning' && h.subject === key);

/** Why this one is not said again yet, or null when it may be. */
function resting(m: NudgeMessage, o: NudgeOption, history: NudgePast[], today: string): string | null {
  if (m.group === 'collab') return null; // first_collab_gap() keeps its rhythm
  const same = history.filter((h) => said(h, m.key));
  if (same[0] && daysBetween(same[0].day, today) < m.every) return `sent ${daysBetween(same[0].day, today) || 'less than a'} day${daysBetween(same[0].day, today) > 1 ? 's' : ''} ago`;
  if (m.times != null && same.filter((h) => o.subject == null || h.subject === o.subject).length >= m.times) return `already said ${m.times === 1 ? 'once' : `${m.times} times`}`;
  return null;
}

export interface PickOptions {
  /** A person on the team pressed Send: the clock and the limits do not apply, choices and switches do. */
  byHand?: boolean;
  /** For a preview: ignore the hour, so the page can say what today would bring. */
  anyHour?: boolean;
}

export function pickNudge(person: NudgePerson, r: NudgeRules, now: number | Date = Date.now(), options: PickOptions = {}): NudgeDecision {
  if (options.byHand || !getsNothing(person, r)) return choose(person, r, now, options, 'all');
  const real = person.options.some((o) => ALWAYS.has(o.reason)) ? choose(person, r, now, options, 'always') : null;
  return real?.pick ? real : choose(person, r, now, options, 'written_down');
}

/** `always`: only what nobody may miss. `written_down`: the rest, for someone reminders have not reached. */
function choose(person: NudgePerson, r: NudgeRules, now: number | Date, { byHand = false, anyHour = false }: PickOptions, which: 'all' | 'always' | 'written_down'): NudgeDecision {
  const nothing = which === 'written_down';
  const p = nothing ? person : withoutHeld(person);
  const at = new Date(now).getTime();
  const no = (why: string): NudgeDecision => ({ pick: null, why });
  const today = istDay(at);
  const active = Date.parse(p.last_active_at ?? p.joined_at);

  if (p.suspended) return no('Their account is suspended.');
  if (p.opted_out) return no('They turned reminders off.');
  const openedToday = istDay(active) === today;
  const pace = nudgePace(nudgeQuietDays(p, today));
  const slot = !byHand && p.sent_today.length ? 2 : 1;
  const hour = istHour(at);
  const opening = pace.evening ? Math.max(nudgeHour(p, r), nudgeEvening(p, r)) : nudgeHour(p, r);

  if (!byHand) {
    if (!covers(r.mode, p.test)) return no(r.mode === 'off' ? 'Reminders are switched off.' : 'Reminders are on for test accounts only.');
    if (at - Date.parse(p.joined_at) < 20 * HOUR) return no('They joined less than a day ago.');
    if (at - active > 60 * DAY) return no('Away for more than 60 days, so we stopped.');
    if (p.heard_today) return no('They already heard from Influnet today.');
    if (slot === 2) {
      if (p.sent_today.length >= Math.min(r.per_day, 2)) return no(`They already got ${p.sent_today.length === 1 ? 'a reminder' : 'two reminders'} today.`);
      if (!pace.twice) return no('One a day is enough for them now.');
      const sent = istHour(p.sent_today[0]);
      if (nudgeEvening(p, r) - sent < APART) return no('They already got a reminder today, too late for a second one.');
    }
    if (!anyHour) {
      if (hour < r.from_hour || hour >= r.until_hour) return no('Quiet hours.');
      const from = slot === 2 ? nudgeEvening(p, r) : opening;
      if (hour < from) return no(slot === 2 ? `The second one goes out from ${from}:00.` : `Waiting for their hour, ${from}:00.`);
      if (at - active < REST_WAITING * HOUR) return no('They were just here.');
    }
  }

  const last = p.history.find((h) => !h.by_hand && h.day < today);
  const push = p.reach === 'on';
  const mayEmail = !byHand && covers(r.email_mode, p.test) && p.email_ok;
  const emailResting = !!p.last_email_on && daysBetween(p.last_email_on, today) < r.email_gap_days;
  let reason = 'There is nothing to say to them today.';
  // The first thing that stopped the best option is the most useful answer.
  let first = true;
  const skip = (why: string) => { if (first) reason = why; first = false; };

  const on = (m: NudgeMessage | null): m is NudgeMessage => !!m && covers(r.messages[m.key]?.mode, p.test);
  const week = (key: string) => p.history.filter((h) => said(h, key) && daysBetween(h.day, today) < 7).length;
  // Said less this week goes first, and a kind they answer counts for up to one time less.
  // A good morning, when it may be said again, goes before both.
  const turn = (m: NudgeMessage) => m.key === 'morning' ? -9 : week(m.key) - 2 * (nudgePull(p.history, m.group) - 0.5);
  const rank = (list: NudgeOption[]) => list
    .flatMap((o) => { const m = nudgeMessage(o.reason); return on(m) ? [{ o, m }] : []; })
    .sort((a, b) => a.m.tier - b.m.tier || (a.m.tier === 3 ? turn(a.m) - turn(b.m) : 0) || a.m.rank - b.m.rank);

  // What only this moment knows: it is their morning, the day is ending, or we are giving up for a while.
  const moment: NudgeOption[] = [];
  const streak = p.options.find((o) => o.reason === 'streak');
  if (slot === 2 && streak) moment.push({ reason: 'streak_tonight', subject: null, detail: streak.detail });
  if (pace.gap > 1 && !p.history.some((h) => h.reason === 'quieter' && h.day > lastSeen(p))) moment.push({ reason: 'quieter', subject: null, detail: {} });
  if (slot === 1 && !byHand && (anyHour ? opening : hour) < 12) {
    const plan = rank(p.options).find(({ o, m }) => m.tier === 3 && morningPlan(o.reason, o.detail) && !resting(m, o, p.history, today));
    if (plan) moment.push({ reason: 'morning', subject: plan.o.reason, detail: { name: p.name, plan: plan.o.reason, about: plan.o.detail } });
  }
  const ranked = rank([...p.options, ...moment]);

  for (const { o, m } of ranked) {
    if (which !== 'all' && ALWAYS.has(m.key) !== (which === 'always')) continue;
    if (!byHand) {
      if (m.group === 'collab' && notYet(p, r)) { skip('Not in the first group that gets reminders.'); continue; }
      const rest = resting(m, o, p.history, today);
      if (rest) { skip(`${m.name}: ${rest}.`); continue; }
      if (m.tier > 1 && last && daysBetween(last.day, today) < pace.gap) { skip(`They did not react to the last ones, so we wait ${pace.gap} days between them.`); continue; }
      if (!anyHour && m.group !== 'waiting' && at - active < REST * HOUR) { skip('They were just here.'); continue; }
      if (openedToday && COME_BACK.includes(m.key)) { skip('They already opened Influnet today.'); continue; }
      // The rest waits for the evening, as the one reminder of a day they were here by themselves.
      if (m.tier === 3 && openedToday && slot === 1 && !(hour >= nudgeEvening(p, r) && !anyHour)) { skip('They already opened Influnet today.'); continue; }
      if (m.tier === 3 && r.broadcast_later) { skip('A broadcast goes out later today.'); continue; }
    }
    let channel: NudgeChannel = 'push';
    if (!push && !byHand) {
      if (m.email && mayEmail && !emailResting && r.email_left > 0 && !p.email_off.includes(m.email)) channel = 'email';
      // WhatsApp goes here, once Influnet has a number: ahead of email, with its own yes.
      else if (m.group === 'collab') channel = 'app';
      else {
        skip(!mayEmail ? 'No phone notifications, and email is off or their address is not confirmed.'
          : emailResting ? 'No phone notifications, and they got an email a few days ago.'
          : r.email_left <= 0 ? "No phone notifications, and today's reminder emails are used up."
          : 'No phone notifications, and this message is not sent by email.');
        continue;
      }
    }
    return {
      pick: {
        reason: m.key, subject: o.subject, detail: o.detail, channel, slot,
        variant: p.history.filter((h) => h.reason === m.key).length % 100,
        held: nothing && m.group !== 'collab',
      },
      why: m.who,
    };
  }
  return no(reason);
}

/** Steps that take real days, so asking the next morning would be silly. */
const SLOW_STEPS = ['shoot_done', 'write_plan', 'send_draft', 'send_work'];

export interface NudgeProject extends MomentProject { updated_at: string; partner?: string | null }

/** The projects where the next step is this person's, from the same words the app shows. */
export function turnOption(projects: NudgeProject[], me: string, now: number | Date = Date.now()): NudgeOption | null {
  const at = new Date(now).getTime();
  const mine = projects
    .flatMap((x) => {
      const m = projectMoment(x, me, x.partner ?? 'Your partner');
      const act = m.primary?.act;
      if (m.turn !== 'you' || !act || act === 'rate' || act === 'support') return [];
      const quiet = at - Date.parse(x.updated_at);
      // Untouched for a month is a project both sides left, not a step to chase.
      if (quiet < (SLOW_STEPS.includes(act) ? 3 * DAY : 12 * HOUR) || quiet > 30 * DAY) return [];
      return [{ x, act }];
    })
    .sort((a, b) => Date.parse(b.x.updated_at) - Date.parse(a.x.updated_at));
  if (!mine.length) return null;
  const { x, act } = mine[0];
  return {
    reason: 'turn', subject: `${x.id}:${x.current_stage}:${act}`,
    detail: { count: mine.length, id: x.id, title: x.title, person: x.partner ?? null, act },
  };
}

export interface NudgeGroup { people: number; came: number; came_var: number; did: number; did_var: number }
export interface NudgeVerdict { sent: number; held: number; difference: number; verdict: 'too_early' | 'helps' | 'hurts' | 'no_difference' }

/** People needed on each side before a difference means anything. */
export const NUDGE_COMPARE_MIN = 30;

/**
 * Did reminded people come back more than the ones who got nothing? Each person counts
 * once (their own share of days). Only a gap bigger than chance would give 19 times in
 * 20 is called a difference.
 */
export function compareNudgeGroups(sent: NudgeGroup | undefined, held: NudgeGroup | undefined, what: 'came' | 'did' = 'came'): NudgeVerdict {
  const a = Number(sent?.[what] ?? 0);
  const b = Number(held?.[what] ?? 0);
  const base = { sent: a, held: b, difference: a - b };
  if (!sent || !held || sent.people < NUDGE_COMPARE_MIN || held.people < NUDGE_COMPARE_MIN) return { ...base, verdict: 'too_early' };
  const error = Math.sqrt(Number(sent[`${what}_var`]) / sent.people + Number(held[`${what}_var`]) / held.people);
  if (Math.abs(a - b) <= 1.96 * error || a === b) return { ...base, verdict: 'no_difference' };
  return { ...base, verdict: a > b ? 'helps' : 'hurts' };
}
