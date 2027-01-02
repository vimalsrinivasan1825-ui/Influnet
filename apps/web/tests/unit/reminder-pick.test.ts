import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareNudgeGroups, isHeldBack, isOutsideShare, morningPlan, NUDGE_MESSAGES, nudgeBucket, nudgePace, nudgeQuietDays, nudgeText, nudgeWhen, nudgeWordsProblem, pickNudge, turnOption,
  type NudgePast, type NudgePerson, type NudgeProject, type NudgeRules,
} from '@influnet/core';

/** 18:30 in India on 31 December. */
const NOW = Date.parse('2026-12-31T13:00:00Z');
const at = (hourIst: number, day = '2026-12-31') => Date.parse(`${day}T${String(hourIst).padStart(2, '0')}:30:00+05:30`);
const back = (days: number) => new Date(NOW - days * 86_400_000).toISOString().slice(0, 10);
const past = (reason: string, days: number, more: Partial<NudgePast> = {}): NudgePast => ({ reason, subject: null, day: back(days), answered: true, by_hand: false, ...more });
const option = (reason: string, subject: string | null = null, detail = {}) => ({ reason, subject, detail });

const person = (more: Partial<NudgePerson> = {}): NudgePerson => ({
  id: '11111111-1111-4111-8111-111111111111', name: 'maya rao', test: false, opted_out: false, suspended: false,
  joined_at: '2026-11-01T00:00:00Z', last_active_at: '2026-12-30T06:00:00Z', usual_hour: null, evening_hour: null, reach: 'on',
  email_ok: true, email_off: [], last_email_on: null, sent_today: [], heard_today: false, history: [], options: [option('request', 'r1', { count: 1, brand: 'Chai Co' })], ...more,
});
const rules = (more: Partial<NudgeRules> = {}): NudgeRules => ({
  mode: 'everyone', email_mode: 'everyone', from_hour: 9, until_hour: 21, usual_hour: 18, per_day: 2, holdout_percent: 0, share_percent: 100, chosen: [], email_gap_days: 3, email_left: 30, broadcast_later: false,
  messages: Object.fromEntries(NUDGE_MESSAGES.map((m) => [m.key, { mode: 'everyone' as const }])), ...more,
});
const got = (p: Partial<NudgePerson> = {}, r: Partial<NudgeRules> = {}, now = NOW) => pickNudge(person(p), rules(r), now).pick?.reason ?? null;
const why = (p: Partial<NudgePerson> = {}, r: Partial<NudgeRules> = {}, now = NOW) => pickNudge(person(p), rules(r), now).why;

describe('choosing the one message', () => {
  it('puts someone waiting before anything else', () => {
    expect(got({ options: [option('campaigns'), option('streak'), option('turn', '1:x'), option('request', 'r1')] })).toBe('request');
    expect(got({ options: [option('campaigns'), option('campaign_match', 'c1'), option('turn', '1:x')] })).toBe('turn');
  });
  it('takes turns among the rest, least sent this week first', () => {
    const options = [option('streak'), option('campaigns'), option('viewed')];
    expect(got({ options })).toBe('streak');
    expect(got({ options, history: [past('streak', 2)] })).toBe('viewed');
    expect(got({ options, history: [past('viewed', 2), past('streak', 4)] })).toBe('campaigns');
  });
  it('changes the wording every time', () => {
    const d = pickNudge(person({ history: [past('request', 3, { subject: 'old' }), past('request', 9, { subject: 'older' })] }), rules(), NOW);
    expect(d.pick?.variant).toBe(2);
  });
  it('sends nothing when there is nothing true to say', () => {
    expect(got({ options: [] })).toBeNull();
    expect(why({ options: [] })).toMatch(/nothing to say/);
  });
  it('ignores a reason it does not know', () => expect(got({ options: [option('from_the_future')] })).toBeNull());
});

describe('when it may be sent', () => {
  it('never at night in India', () => {
    for (const h of [21, 22, 23, 0, 3, 8]) expect(got({ usual_hour: 9, last_active_at: '2026-12-28T00:00:00Z' }, {}, at(h)), `${h}`).toBeNull();
    for (const h of [9, 14, 20]) expect(got({ usual_hour: 9, last_active_at: '2026-12-28T00:00:00Z' }, {}, at(h)), `${h}`).toBe('request');
  });
  it('waits for the hour they usually open the app, 18:00 when we do not know it', () => {
    expect(got({ usual_hour: 20 }, {}, at(19))).toBeNull();
    expect(got({ usual_hour: 20 }, {}, at(20))).toBe('request');
    expect(got({}, {}, at(17))).toBeNull();
    // Someone who opens it at 2 at night hears at 9, someone at 23:00 at 20:00.
    expect(got({ usual_hour: 2 }, {}, at(9))).toBe('request');
    expect(got({ usual_hour: 23 }, {}, at(20))).toBe('request');
  });
  it('says nothing on a day with a broadcast or a live notice', () => expect(got({ heard_today: true })).toBeNull());
  it('leaves them alone for an hour when someone is waiting, and for three with anything else', () => {
    const ago = (hours: number) => ({ last_active_at: new Date(NOW - hours * 3_600_000).toISOString() });
    expect(got(ago(0.9))).toBeNull();
    expect(got(ago(1.1))).toBe('request');
    const small = { options: [option('campaigns')] };
    expect(got({ ...small, ...ago(2) })).toBeNull();
    expect(why({ ...small, last_active_at: new Date(at(19) - 2 * 3_600_000).toISOString() }, {}, at(19))).toMatch(/just here/);
  });
  it('after they opened it by themselves, keeps the small things for the evening and never asks them to come back', () => {
    const opened = { last_active_at: new Date(NOW - 5 * 3_600_000).toISOString() };
    expect(got(opened)).toBe('request');
    expect(got({ ...opened, options: [option('campaigns')] })).toBeNull();
    expect(got({ ...opened, options: [option('campaigns')] }, {}, at(19))).toBe('campaigns');
    for (const key of ['away', 'streak', 'star']) expect(got({ ...opened, options: [option(key, null, { days: 4 })] }, {}, at(19)), key).toBeNull();
  });
  it('leaves room for a broadcast later today', () => {
    expect(got({ options: [option('campaigns')] }, { broadcast_later: true })).toBeNull();
    expect(got({}, { broadcast_later: true })).toBe('request');
  });
  it('leaves new people alone for 20 hours, and people away for 60 days for good', () => {
    expect(got({ joined_at: new Date(NOW - 10 * 3_600_000).toISOString(), last_active_at: null })).toBeNull();
    expect(got({ last_active_at: new Date(NOW - 61 * 86_400_000).toISOString() })).toBeNull();
  });
});

describe('when it stops', () => {
  it('after its number of times about the same thing, and starts again for a new thing', () => {
    const history = [past('request', 2, { subject: 'r1' }), past('request', 5, { subject: 'r1' }), past('request', 8, { subject: 'r1' })];
    expect(got({ history })).toBeNull();
    expect(why({ history })).toMatch(/already said 3 times/);
    expect(got({ history, options: [option('request', 'r2')] })).toBe('request');
  });
  it('is never the same message two days running, a deadline that ends today or tomorrow apart', () => {
    for (const m of NUDGE_MESSAGES.filter((x) => x.group !== 'collab')) {
      const next = got({ options: [option(m.key, 's')], history: [past(m.key, 1, { subject: 'other' })] });
      expect(next, m.key).toBe(['verify_deadline', 'streak_tonight'].includes(m.key) ? m.key : null);
    }
  });
  it('for anyone who opted out or is suspended, even by hand', () => {
    for (const p of [{ opted_out: true }, { suspended: true }]) expect(pickNudge(person(p), rules(), NOW, { byHand: true }).pick).toBeNull();
  });
});

/** 6 AM to 9 PM, 9 AM for people we do not know: what 292 sets. */
const day = { from_hour: 6, usual_hour: 9 };
const sentAt = (hour: number) => ({ sent_today: [new Date(at(hour)).toISOString()] });

describe('their own day', () => {
  it('starts at 6 for one person and at 11 for another', () => {
    for (const h of [6, 9, 11]) {
      expect(got({ usual_hour: h }, day, at(h - 1)), `${h}`).toBeNull();
      expect(got({ usual_hour: h }, day, at(h)), `${h}`).toBe('request');
    }
    expect(got({ usual_hour: 4 }, day, at(5))).toBeNull();
    expect(got({}, day, at(8))).toBeNull();
    expect(got({}, day, at(9))).toBe('request');
  });
  it('opens with a good morning and the best small thing for today, before noon only', () => {
    const p = { usual_hour: 7, options: [option('portfolio', '2', { count: 2 })] };
    const pick = pickNudge(person(p), rules(day), at(7)).pick!;
    expect(pick).toMatchObject({ reason: 'morning', subject: 'portfolio', slot: 1 });
    const text = nudgeText('morning', 0, pick.detail)!;
    expect(text.title).toBe('Inzu here. Good morning, Maya!');
    expect(text.body).toMatch(/one more piece/);
    expect(text.link).toBe(nudgeText('portfolio', 0, { count: 2 })!.link);
    expect(got({ ...p, usual_hour: 13 }, day, at(13))).toBe('portfolio');
    // Somebody waiting is said as it is, and with nothing to do there is no empty hello.
    expect(got({ usual_hour: 7 }, day, at(7))).toBe('request');
    expect(got({ usual_hour: 7, options: [] }, day, at(7))).toBeNull();
  });
  it('greets every second morning, about something new each time', () => {
    const options = [option('portfolio', '2', { count: 2 }), option('viewed', null, { count: 3 }), option('setup', 'price', { count: 1, item: 'price' })];
    const p = { usual_hour: 7, options };
    const first = pickNudge(person(p), rules(day), at(7)).pick!;
    const next = pickNudge(person({ ...p, history: [past('morning', 1, { subject: first.subject })] }), rules(day), at(7)).pick!;
    expect(next.reason).not.toBe('morning');
    expect(next.reason).not.toBe(first.subject);
    const after = pickNudge(person({ ...p, history: [past(next.reason, 1), past('morning', 2, { subject: first.subject })] }), rules(day), at(7)).pick!;
    expect(after.reason).toBe('morning');
    expect([first.subject, next.reason]).not.toContain(after.subject);
  });
  it('leaves the name out when it would not read well', () => {
    for (const name of [null, '', '@maya_01', 'x', 'Venkatanarasimharajuvaripeta']) expect(nudgeText('morning', 0, { name, plan: 'star' })!.title).toBe('Inzu here. Good morning!');
  });
});

describe('the second one, and being ignored', () => {
  const options = [option('portfolio', '2', { count: 2 }), option('viewed', null, { count: 3 })];
  const p = { usual_hour: 8, options, ...sentAt(8), history: [past('morning', 0, { subject: 'portfolio', answered: false })] };
  it('a second one goes out in their evening, about something else', () => {
    expect(got(p, day, at(18))).toBeNull();
    expect(pickNudge(person(p), rules(day), at(19)).pick).toMatchObject({ reason: 'viewed', slot: 2 });
    expect(got({ ...p, options: [options[0]] }, day, at(19))).toBeNull();
    expect(got({ ...p, evening_hour: 17 }, day, at(17))).toBe('viewed');
  });
  it('also when they have been here, but not when it is too close, when it is switched off, and never a third', () => {
    expect(got({ ...p, last_active_at: new Date(at(9)).toISOString() }, day, at(19))).toBe('viewed');
    expect(got({ ...p, last_active_at: new Date(at(17)).toISOString() }, day, at(19))).toBeNull();
    expect(got({ ...p, ...sentAt(15) }, day, at(19))).toBeNull();
    expect(got(p, { ...day, per_day: 1 }, at(19))).toBeNull();
    expect(got({ ...p, sent_today: [...p.sent_today, new Date(at(14)).toISOString()] }, day, at(19))).toBeNull();
  });
  it('a streak about to end is said that evening', () => {
    expect(got({ ...p, options: [...options, option('streak', null, { days: 6 })] }, day, at(19))).toBe('streak_tonight');
    expect(got({ usual_hour: 8, options: [option('streak', null, { days: 6 })] }, day, at(19))).toBe('streak');
  });
  // Reminded every day since they were last here.
  const quiet = (n: number, first = 1) => ({ last_active_at: new Date(NOW - (n + first) * 86_400_000).toISOString(), history: Array.from({ length: n }, (_, i) => past('campaigns', first + i, { answered: false })) });
  it('days of silence change the plan, and opening Influnet starts it again', () => {
    expect([0, 4, 5, 9, 10, 14, 15, 40].map((n) => { const x = nudgePace(n); return [x.twice, x.evening, x.gap]; }))
      .toEqual([[true, false, 1], [true, false, 1], [false, true, 1], [false, true, 1], [false, true, 3], [false, true, 3], [false, true, 7], [false, true, 7]]);
    expect(nudgeQuietDays(person(quiet(6)), '2026-12-31')).toBe(6);
    // Two on the same day are one day.
    expect(nudgeQuietDays(person({ ...quiet(1), history: [past('star', 1), past('viewed', 1)] }), '2026-12-31')).toBe(1);
    expect(nudgeQuietDays(person({ ...quiet(6), last_active_at: new Date(NOW - 3_600_000).toISOString() }), '2026-12-31')).toBe(0);
  });
  it('after five days it tries the evening, once', () => {
    const late = { ...quiet(5), usual_hour: 8, options: [option('viewed', null, { count: 3 })] };
    expect(got(late, day, at(8))).toBeNull();
    expect(got(late, day, at(19))).toBe('viewed');
    expect(got({ ...late, ...sentAt(8) }, day, at(19))).toBeNull();
  });
  it('after ten it says once that it will send fewer, and does', () => {
    expect(got({ ...quiet(10), options }, day, at(19))).toBeNull();
    expect(got({ ...quiet(10, 3), options }, day, at(19))).toBe('quieter');
    const told = quiet(10, 3);
    told.history.unshift(past('quieter', 3, { answered: false }));
    expect(got({ ...told, options }, day, at(19))).toBe('portfolio');
    // A brand waiting for an answer is still said.
    expect(got(quiet(10), day, at(19))).toBe('request');
  });
  it('what they answer goes ahead of what they ignore', () => {
    const both = [option('streak', null, { days: 3 }), option('campaigns', null, { count: 2 })];
    expect(got({ options: both })).toBe('streak');
    const history = [8, 11, 14, 17, 20].flatMap((d) => [past('campaigns', d), past('streak', d + 1, { answered: false })]);
    expect(got({ options: both, history })).toBe('campaigns');
  });
  it('the console says it in words', () => {
    expect(nudgeWhen(person({ usual_hour: 6 }), rules(day), NOW)).toBe('6 AM, again at 7 PM');
    expect(nudgeWhen(person(quiet(11)), rules(day), NOW)).toBe('7 PM (their hour is not known yet), every 3 days');
  });
});

describe('the switches', () => {
  it('one stops everything', () => expect(got({ test: true }, { mode: 'off' })).toBeNull());
  it('test reaches test accounts only', () => {
    expect(got({}, { mode: 'test' })).toBeNull();
    expect(got({ test: true }, { mode: 'test' })).toBe('request');
  });
  it('a message that is off, or was never switched on, is not sent, by hand either', () => {
    expect(got({}, { messages: {} })).toBeNull();
    expect(got({}, { messages: { request: { mode: 'test' } } })).toBeNull();
    expect(got({ test: true }, { messages: { request: { mode: 'test' } } })).toBe('request');
    expect(pickNudge(person(), rules({ messages: { request: { mode: 'off' } } }), NOW, { byHand: true }).pick).toBeNull();
  });
  it('by hand skips the clock and the limits', () => {
    const p = person({ sent_today: [new Date(NOW - 3_600_000).toISOString()], heard_today: true, history: [past('request', 0, { subject: 'r1' })] });
    expect(pickNudge(p, rules({ mode: 'off' }), at(23), { byHand: true }).pick?.reason).toBe('request');
  });
});

describe('people no push can reach', () => {
  const off = { reach: 'none' };
  const channel = (p: Partial<NudgePerson>, r: Partial<NudgeRules> = {}) => pickNudge(person(p), rules(r), NOW).pick?.channel ?? null;
  it('get an email, but only for what is waiting', () => {
    expect(channel(off)).toBe('email');
    expect(channel({ ...off, options: [option('campaigns')] })).toBeNull();
    // The best one has no email, the next one does.
    expect(got({ ...off, options: [option('campaign_closing', 'c'), option('verify_flagged')] })).toBe('verify_flagged');
  });
  it('within every limit', () => {
    expect(channel(off, { email_mode: 'off' })).toBeNull();
    expect(channel(off, { email_mode: 'test' })).toBeNull();
    expect(channel(off, { email_left: 0 })).toBeNull();
    expect(channel({ ...off, email_ok: false })).toBeNull();
    expect(channel({ ...off, email_off: ['collab'] })).toBeNull();
    expect(channel({ ...off, last_email_on: back(2) })).toBeNull();
    expect(channel({ ...off, last_email_on: back(3) })).toBe('email');
  });
  it('and never by email when their phone works', () => expect(channel({})).toBe('push'));
});

describe('the group that gets nothing', () => {
  it('is always the same people, about as many as asked for', () => {
    const ids = Array.from({ length: 4000 }, (_, i) => `${i.toString(16).padStart(8, '0')}-0000-4000-8000-${(i * 7919).toString(16).padStart(12, '0')}`);
    const held = ids.filter((id) => isHeldBack({ id, test: false }, 10));
    expect(held.length / ids.length).toBeGreaterThan(0.08);
    expect(held.length / ids.length).toBeLessThan(0.12);
    expect(held.every((id) => isHeldBack({ id, test: false }, 20))).toBe(true);
    expect(nudgeBucket(ids[5])).toBe(nudgeBucket(ids[5]));
  });
  it('is written down as held, never holds a test account or the Influnet collab', () => {
    const unread = person({ options: [option('unread')] });
    expect(pickNudge(unread, rules({ holdout_percent: 50 }), NOW).pick?.held).toBe(isHeldBack(unread, 50));
    const all = rules({ holdout_percent: 100 });
    expect(pickNudge(person({ options: [option('unread')] }), all, NOW).pick?.held).toBe(true);
    expect(pickNudge(person({ test: true }), all, NOW).pick?.held).toBe(false);
    expect(pickNudge(person({ options: [option('collab_today')] }), all, NOW).pick?.held).toBe(false);
  });
});

describe('reminders for a share of real people first', () => {
  const ids = Array.from({ length: 4000 }, (_, i) => `${i.toString(16).padStart(8, '0')}-0000-4000-8000-${(i * 7919).toString(16).padStart(12, '0')}`);
  const inside = (share: number) => ids.filter((id) => !isOutsideShare({ id, test: false }, share));
  const first = rules({ share_percent: 5 });
  const inId = inside(5)[0];
  const outId = ids.find((id) => isOutsideShare({ id, test: false }, 5))!;
  it('is about as many as asked for, and a bigger share keeps the same people', () => {
    expect(inside(0)).toHaveLength(0);
    expect(inside(100)).toHaveLength(4000);
    expect(inside(5).length / 4000).toBeGreaterThan(0.035);
    expect(inside(5).length / 4000).toBeLessThan(0.065);
    const wider = new Set(inside(20));
    expect(inside(5).every((id) => wider.has(id))).toBe(true);
    // The comparison group is let in last.
    expect(inside(90).some((id) => isHeldBack({ id, test: false }, 10))).toBe(false);
  });
  it('sends to the people inside it and to test accounts, and only writes the rest down', () => {
    expect(pickNudge(person({ id: inId }), first, NOW).pick?.held).toBe(false);
    expect(pickNudge(person({ id: outId, options: [option('unread')] }), first, NOW).pick).toMatchObject({ reason: 'unread', held: true });
    expect(pickNudge(person({ id: outId, test: true }), first, NOW).pick?.held).toBe(false);
    expect(pickNudge(person({ id: outId }), first, NOW, { byHand: true }).pick?.held).toBe(false);
  });
  it('always holds the people chosen by name, and only them at 0', () => {
    const only = rules({ share_percent: 0, holdout_percent: 50, chosen: [outId] });
    expect(pickNudge(person({ id: outId }), only, NOW).pick?.held).toBe(false);
    expect(pickNudge(person({ id: outId, options: [option('collab_today')] }), only, NOW).pick?.reason).toBe('collab_today');
    expect(ids.filter((id) => id !== outId).every((id) => pickNudge(person({ id, options: [option('unread')] }), only, NOW).pick?.held)).toBe(true);
  });
  it('always sends a real request, to everyone, and nothing else with it', () => {
    const none = rules({ share_percent: 0, holdout_percent: 10 });
    const both = [option('star'), option('request')];
    expect(ids.slice(0, 300).every((id) => pickNudge(person({ id }), none, NOW).pick?.held === false)).toBe(true);
    // A business with no request yet is not in the trial either.
    expect(pickNudge(person({ id: outId, options: [option('first_request')] }), none, NOW).pick).toMatchObject({ reason: 'first_request', held: false });
    // Held on earlier days, as happened to a real creator: it was never sent, so it goes now.
    const before = [past('request', 1, { held: true, answered: false })];
    expect(pickNudge(person({ id: outId, options: both, history: before }), none, NOW).pick).toMatchObject({ reason: 'request', held: false, variant: 0 });
    // Really sent yesterday: it rests, and the others are still only written down.
    const sent = pickNudge(person({ id: outId, options: both, history: [past('request', 1)] }), none, NOW).pick;
    expect(sent?.reason).not.toBe('request');
    expect(sent?.held ?? true).toBe(true);
    // The switches, their own choice and quiet hours still hold.
    expect(pickNudge(person({ id: outId }), rules({ share_percent: 0, mode: 'test' }), NOW).pick).toBeNull();
    expect(pickNudge(person({ id: outId, opted_out: true }), none, NOW).pick).toBeNull();
    expect(pickNudge(person({ id: outId }), none, at(23)).pick).toBeNull();
  });
  it('keeps the Influnet collab inside it too', () => {
    const options = [option('collab_today')];
    expect(pickNudge(person({ id: inId, options }), first, NOW).pick?.reason).toBe('collab_today');
    expect(pickNudge(person({ id: outId, options }), first, NOW)).toMatchObject({ pick: null, why: expect.stringMatching(/first group/) });
    expect(pickNudge(person({ id: outId, options }), rules(), NOW).pick?.reason).toBe('collab_today');
  });
  it('does not count what was never sent once somebody is let in', () => {
    const history = Array.from({ length: 12 }, (_, i) => past('star', i + 1, { answered: false, held: true }));
    const quiet = person({ id: outId, usual_hour: 9, last_active_at: '2026-12-10T06:00:00Z', options: [option('star')], history });
    expect(pickNudge(quiet, first, at(9)).pick).toBeNull();
    expect(pickNudge(quiet, rules(), at(9)).pick).toMatchObject({ reason: 'morning', subject: 'star', held: false, variant: 0 });
    expect(nudgeWhen(quiet, rules(), at(9))).toBe('9 AM, again at 7 PM');
  });
});

describe('whose step it is', () => {
  const me = 'brand';
  const p = (more: Partial<NudgeProject>): NudgeProject => ({
    id: 7, title: 'Diwali reel', status: 'active', current_stage: 'sent_for_review', owner_user_id: me, counterparty_user_id: 'creator', stage_progress: {}, partner: 'Maya',
    updated_at: new Date(NOW - 86_400_000).toISOString(), now: { paid: false, pay_by_hand: false, claim: null, draft_sent: true, fix: null, terms_change: null }, ...more,
  });
  it('comes from the same words the app shows', () => {
    expect(turnOption([p({})], me, NOW)).toMatchObject({ subject: '7:sent_for_review:approve_draft', detail: { count: 1, person: 'Maya', act: 'approve_draft' } });
    expect(turnOption([p({})], 'creator', NOW)).toBeNull();
    // The creator is filming: never "your move" to the brand.
    expect(turnOption([p({ current_stage: 'shooting_in_progress' })], me, NOW)).toBeNull();
  });
  it('waits 12 hours, 3 days for real work, and drops a project untouched for a month', () => {
    const old = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
    expect(turnOption([p({ updated_at: old(0.2) })], me, NOW)).toBeNull();
    expect(turnOption([p({ current_stage: 'shooting_in_progress', updated_at: old(1) })], 'creator', NOW)).toBeNull();
    expect(turnOption([p({ current_stage: 'shooting_in_progress', updated_at: old(4) })], 'creator', NOW)?.detail.act).toBe('shoot_done');
    expect(turnOption([p({ updated_at: old(31) })], me, NOW)).toBeNull();
  });
  it('never puts an amount on a lock screen', () => {
    const o = turnOption([p({ current_stage: 'final_payment', budget: 5000 })], me, NOW)!;
    for (let v = 0; v < 3; v++) expect(Object.values(nudgeText('turn', v, o.detail)!).join(' ')).not.toMatch(/₹|5,?000/);
  });
});

describe('the words', () => {
  it('fit a lock screen with the example and with the longest names', () => {
    const long = { person: 'Lakshmi Venkataramanan Iyer', brand: 'The Great Indian Snack Company Private Limited', title: 'A very long project title that would never fit on a phone', topic: 'lifestyle', count: 12, days: 120, days_left: 2, goal: 50_000, stars: 900 };
    for (const m of NUDGE_MESSAGES) for (const d of [m.sample, { ...m.sample, ...long }]) for (let v = 0; v < 8; v++) {
      const t = nudgeText(m.key, v, d)!;
      expect(t.title.length, `${m.key}: ${t.title}`).toBeLessThanOrEqual(45);
      expect(`${t.title} ${t.body}`, m.key).not.toMatch(/[{}]|undefined|NaN/);
    }
  });
  it('built in pass the check the team’s own words go through', () => {
    for (const m of NUDGE_MESSAGES) expect(nudgeWordsProblem(m.key, m.words), m.key).toBeNull();
  });
  // The owner, 2026-12-31: Influnet does not hand out projects, so nothing may hint at it.
  it('hint at waiting brands or work only where a request, a deal or a campaign is real', () => {
    const real = ['request', 'proposal', 'turn', 'unread', 'applicants', 'said_yes', 'campaign_closing', 'campaign_match', 'campaigns', 'viewed'];
    const plans = NUDGE_MESSAGES.map((m) => morningPlan(m.key, m.sample)).filter(Boolean).join(' ');
    expect(plans).not.toMatch(/brands? (are|is) (waiting|looking|choosing)|find (you|work|projects?)|paid collab|new projects?|come to you/i);
    for (const m of NUDGE_MESSAGES.filter((x) => !real.includes(x.key))) {
      for (const [title, body] of [...m.words.one, ...(m.words.many ?? [])]) {
        expect(`${title} ${body}`, m.key).not.toMatch(/brands? (are|is) (waiting|looking|choosing)|find (you|work|projects?)|paid collab|new projects?|come to you|picked more/i);
      }
    }
  });
  it('say the collab reward from its setting, never a fixed period', () => {
    const said = (months?: number) => nudgeText('collab_offered', 0, { goal: 5000, months })!.body;
    expect(said(6)).toContain('6 months');
    expect(said()).not.toMatch(/month|year/);
  });
  it('have a picture of Inzu that exists, and leave his name out while he is switched off', () => {
    for (const m of NUDGE_MESSAGES) {
      expect(existsSync(join(process.cwd(), `public/inzu/${m.pose}.jpg`)), m.key).toBe(true);
      for (let v = 0; v < 8; v++) for (const d of [m.sample, { ...m.sample, count: 3 }]) expect(Object.values(nudgeText(m.key, v, d, null, false)!).join(' '), m.key).not.toMatch(/inzu/i);
    }
    expect(nudgeText('portfolio', 0, { count: 0 })!.body).toBe('It has no past work yet. Add your best reel?');
    expect(nudgeText('portfolio', 0, { count: 2 })!.body).toBe('It shows 2 pieces of past work. Add one more?');
  });
  it('written by the team are used, and checked first', () => {
    expect(nudgeText('request', 0, { count: 1, brand: 'Chai Co' }, { one: [['Say hi to {brand}', 'They asked.']] })?.title).toBe('Say hi to Chai Co');
    expect(nudgeWordsProblem('request', { one: [['Hi {name}', 'x']] })).toMatch(/\{brand\}/);
    expect(nudgeWordsProblem('request', { one: [['Hi {brand', 'x']] })).toBeTruthy();
    expect(nudgeWordsProblem('request', { one: [] })).toBeTruthy();
    expect(nudgeWordsProblem('request', { one: [['x'.repeat(46), 'y']] })).toMatch(/too long/);
    expect(nudgeWordsProblem('unread', { one: [['a', 'b']], many: [['a', 'b']] })).toBeTruthy();
  });
});

describe('the database and the list agree (migrations 285, 287 and 292)', () => {
  const sql = readFileSync(join(__dirname, '../../../../supabase/migrations/285_reminder_system.sql'), 'utf8');
  const added = readFileSync(join(__dirname, '../../../../supabase/migrations/287_reminder_share_link.sql'), 'utf8');
  const personal = readFileSync(join(__dirname, '../../../../supabase/migrations/292_personal_mornings.sql'), 'utf8');
  const brands = readFileSync(join(__dirname, '../../../../supabase/migrations/303_brand_invites.sql'), 'utf8');
  // These depend on the moment, so pickNudge() works them out.
  const moment = ['turn', 'morning', 'streak_tonight', 'quieter'];
  const keys = NUDGE_MESSAGES.map((m) => m.key);
  it('every message has facts behind it, and every goal is measured', () => {
    const facts = sql.slice(sql.indexOf('options AS ('), sql.indexOf('-- ── 4.')) + added + personal + brands;
    const goals = sql.slice(sql.indexOf('FUNCTION public.nudge_goal_met'), sql.indexOf('-- Every 10 minutes')) + added.slice(added.indexOf("'nudge_goal_met'")) + personal.slice(personal.indexOf('-- ── 5.')) + brands.slice(brands.indexOf("'nudge_goal_met'"));
    for (const k of keys) {
      if (!moment.includes(k)) expect(facts, k).toContain(k.startsWith('collab_') ? "'collab_'" : `'${k}'`);
      if (!['viewed', 'streak', 'star'].includes(k)) expect(goals, k).toMatch(k.startsWith('collab_') ? /'collab%'/ : k.startsWith('verify') ? /'verify%'/ : new RegExp(`'${k}'`));
    }
  });
  it('hours turn on the hour in India, not at half past', () => {
    const fix = readFileSync(join(__dirname, '../../../../supabase/migrations/293_reminders_on_the_hour.sql'), 'utf8');
    expect(fix).toContain("date_trunc('hour', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'");
  });
  it('the newest start for test accounts only', () => {
    const rows = personal.slice(personal.indexOf('INSERT INTO public.nudge_kinds'));
    for (const k of ['morning', 'streak_tonight', 'away', 'one_place', 'quieter']) expect(rows, k).toContain(`'${k}'`);
    expect(rows).toContain("SELECT k, 'test'");
  });
  it('the new messages start off', () => {
    const on = sql.slice(sql.indexOf('INSERT INTO public.nudge_kinds'), sql.indexOf('ON CONFLICT DO NOTHING'));
    for (const k of ['proposal', 'said_yes', 'campaign_match', 'campaign_closing', 'quiet_campaign', 'draft_campaign', 'first_campaign', 'saved_creators', 'looked_creators', 'rate', 'share_link']) expect(on, k).not.toContain(`'${k}'`);
  });
});

describe('compared with people who got nothing', () => {
  const group = (people: number, came: number) => ({ people, came, came_var: came * (1 - came), did: 0, did_var: 0 });
  it('says nothing until there are enough people on both sides', () => {
    expect(compareNudgeGroups(group(500, 0.4), group(29, 0.1)).verdict).toBe('too_early');
    expect(compareNudgeGroups(undefined, undefined).verdict).toBe('too_early');
  });
  it('calls only a gap bigger than chance a difference, either way', () => {
    expect(compareNudgeGroups(group(300, 0.3), group(40, 0.28)).verdict).toBe('no_difference');
    expect(compareNudgeGroups(group(900, 0.4), group(100, 0.2)).verdict).toBe('helps');
    expect(compareNudgeGroups(group(900, 0.2), group(100, 0.4)).verdict).toBe('hurts');
  });
});

describe('where a tap lands', () => {
  it('every message opens a screen the app has, or the page of one project, request or campaign', async () => {
    const { toMobileHref } = await import(/* @vite-ignore */ new URL('../../../mobile/lib/notification-link.ts', import.meta.url).href);
    for (const m of NUDGE_MESSAGES) {
      for (const detail of [m.sample, { ...m.sample, id: '12' }]) {
        const link = typeof m.link === 'function' ? m.link(detail) : m.link;
        expect(toMobileHref(link), `${m.key}: ${link}`).toBeTruthy();
      }
    }
  });
});
