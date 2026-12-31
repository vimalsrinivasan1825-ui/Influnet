/**
 * Chooses the one reminder a person gets today, or says why they get none.
 *
 * Pure: the facts come from `notify_people()` (migration 285), the settings from the
 * console. The dry run, the real run and the tests all call this same function, so what
 * the team is shown is what is sent.
 *
 *   1. Nobody hears from us twice in a day, broadcasts and live notices included.
 *   2. Only between from_hour and until_hour in India, from the person's usual hour on.
 *   3. Someone or something waiting comes first. Everything else takes turns.
 *   4. Three reminders in a row that brought nothing back: every second day. Seven: weekly.
 *   5. A small group gets nothing, so the console can show whether reminders help.
 */
import { nudgeMessage, type NudgeDetail, type NudgeMessage, type NudgeWords } from './nudges';
import { projectMoment, type MomentProject } from './project-moment';

export type NudgeMode = 'off' | 'test' | 'everyone';
export type NudgeChannel = 'push' | 'email' | 'whatsapp' | 'app';

export interface NudgeOption { reason: string; subject: string | null; detail: NudgeDetail }
/** Newest first. `answered`: tapped, came back within 2 hours, or did the thing. */
export interface NudgePast { reason: string; subject: string | null; day: string; answered: boolean; by_hand: boolean }

export interface NudgePerson {
  id: string;
  test: boolean;
  opted_out: boolean;
  suspended: boolean;
  joined_at: string;
  last_active_at: string | null;
  usual_hour: number | null;
  /** push_reach(): only 'on' can be reached by push. */
  reach: string;
  /** A confirmed address that never bounced or complained. */
  email_ok: boolean;
  /** Email choices they turned off. */
  email_off: string[];
  last_email_on: string | null;
  /** What already went out to them today, if anything. */
  told_today: 'reminder' | 'broadcast' | 'notice' | null;
  history: NudgePast[];
  options: NudgeOption[];
}

export interface NudgeRules {
  mode: NudgeMode;
  email_mode: NudgeMode;
  from_hour: number;
  until_hour: number;
  usual_hour: number;
  holdout_percent: number;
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

/** Days to leave between reminders for someone who does not react to them. */
export function nudgeSlowdown(history: NudgePast[]): number {
  let ignored = 0;
  for (const h of history) {
    if (h.by_hand || h.reason.startsWith('collab_')) continue;
    if (h.answered) break;
    ignored += 1;
  }
  return ignored >= 7 ? 7 : ignored >= 3 ? 2 : 1;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

/** The hour this person's reminder may go out from. */
export const nudgeHour = (p: Pick<NudgePerson, 'usual_hour'>, r: Pick<NudgeRules, 'from_hour' | 'until_hour' | 'usual_hour'>) =>
  clamp(p.usual_hour ?? r.usual_hour, r.from_hour, r.until_hour - 1);

/** Why this one is not said again yet, or null when it may be. */
function resting(m: NudgeMessage, o: NudgeOption, history: NudgePast[], today: string): string | null {
  if (m.group === 'collab') return null; // first_collab_gap() keeps its rhythm
  const same = history.filter((h) => h.reason === m.key);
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

export function pickNudge(p: NudgePerson, r: NudgeRules, now: number | Date = Date.now(), { byHand = false, anyHour = false }: PickOptions = {}): NudgeDecision {
  const at = new Date(now).getTime();
  const no = (why: string): NudgeDecision => ({ pick: null, why });
  const today = istDay(at);
  const active = Date.parse(p.last_active_at ?? p.joined_at);

  if (p.suspended) return no('Their account is suspended.');
  if (p.opted_out) return no('They turned reminders off.');
  if (!byHand) {
    if (!covers(r.mode, p.test)) return no(r.mode === 'off' ? 'Reminders are switched off.' : 'Reminders are on for test accounts only.');
    if (at - Date.parse(p.joined_at) < 20 * HOUR) return no('They joined less than a day ago.');
    if (at - active > 60 * DAY) return no('Away for more than 60 days, so we stopped.');
    if (p.told_today) return no({ reminder: 'They already got a reminder today.', broadcast: 'They already got a broadcast today.', notice: 'They already heard from Influnet today.' }[p.told_today]);
    if (!anyHour) {
      const hour = istHour(at);
      if (hour < r.from_hour || hour >= r.until_hour) return no('Quiet hours.');
      if (hour < nudgeHour(p, r)) return no(`Waiting for their usual hour, ${nudgeHour(p, r)}:00.`);
      if (at - active < 3 * HOUR) return no('They were just here.');
    }
  }

  const slow = byHand ? 1 : nudgeSlowdown(p.history);
  const last = p.history.find((h) => !h.by_hand);
  const openedToday = istDay(active) === today;
  const push = p.reach === 'on';
  const mayEmail = !byHand && covers(r.email_mode, p.test) && p.email_ok;
  const emailResting = !!p.last_email_on && daysBetween(p.last_email_on, today) < r.email_gap_days;
  let reason = 'There is nothing to say to them today.';
  // The first thing that stopped the best option is the most useful answer.
  let first = true;
  const skip = (why: string) => { if (first) reason = why; first = false; };

  const week = (key: string) => p.history.filter((h) => h.reason === key && daysBetween(h.day, today) < 7).length;
  const ranked = p.options
    .flatMap((o) => { const m = nudgeMessage(o.reason); return m ? [{ o, m }] : []; })
    .filter(({ m }) => covers(r.messages[m.key]?.mode, p.test))
    .sort((a, b) => a.m.tier - b.m.tier || (a.m.tier === 3 ? week(a.m.key) - week(b.m.key) : 0) || a.m.rank - b.m.rank);

  for (const { o, m } of ranked) {
    if (!byHand) {
      const rest = resting(m, o, p.history, today);
      if (rest) { skip(`${m.name}: ${rest}.`); continue; }
      if (m.tier > 1 && last && daysBetween(last.day, today) < slow) { skip(`They did not react to the last ones, so we wait ${slow} days between them.`); continue; }
      if (m.tier === 3 && openedToday) { skip('They already opened Influnet today.'); continue; }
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
        reason: m.key, subject: o.subject, detail: o.detail, channel,
        variant: p.history.filter((h) => h.reason === m.key).length % 100,
        held: !byHand && m.group !== 'collab' && isHeldBack(p, r.holdout_percent),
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
