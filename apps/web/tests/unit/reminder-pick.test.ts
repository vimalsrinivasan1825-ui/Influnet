import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareNudgeGroups, isHeldBack, NUDGE_MESSAGES, nudgeBucket, nudgeSlowdown, nudgeText, nudgeWordsProblem, pickNudge, turnOption,
  type NudgePast, type NudgePerson, type NudgeProject, type NudgeRules,
} from '@influnet/core';

/** 18:30 in India on 31 December. */
const NOW = Date.parse('2026-12-31T13:00:00Z');
const at = (hourIst: number, day = '2026-12-31') => Date.parse(`${day}T${String(hourIst).padStart(2, '0')}:30:00+05:30`);
const back = (days: number) => new Date(NOW - days * 86_400_000).toISOString().slice(0, 10);
const past = (reason: string, days: number, more: Partial<NudgePast> = {}): NudgePast => ({ reason, subject: null, day: back(days), answered: true, by_hand: false, ...more });
const option = (reason: string, subject: string | null = null, detail = {}) => ({ reason, subject, detail });

const person = (more: Partial<NudgePerson> = {}): NudgePerson => ({
  id: '11111111-1111-4111-8111-111111111111', test: false, opted_out: false, suspended: false,
  joined_at: '2026-11-01T00:00:00Z', last_active_at: '2026-12-30T06:00:00Z', usual_hour: null, reach: 'on',
  email_ok: true, email_off: [], last_email_on: null, told_today: null, history: [], options: [option('request', 'r1', { count: 1, brand: 'Chai Co' })], ...more,
});
const rules = (more: Partial<NudgeRules> = {}): NudgeRules => ({
  mode: 'everyone', email_mode: 'everyone', from_hour: 9, until_hour: 21, usual_hour: 18, holdout_percent: 0, email_gap_days: 3, email_left: 30, broadcast_later: false,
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
  it('is one a day, counting broadcasts and live notices', () => {
    for (const told_today of ['reminder', 'broadcast', 'notice'] as const) expect(got({ told_today })).toBeNull();
  });
  it('waits while they are in the app, and after they opened it only says what is waiting', () => {
    expect(got({ last_active_at: new Date(NOW - 3_600_000).toISOString() })).toBeNull();
    const opened = { last_active_at: new Date(NOW - 5 * 3_600_000).toISOString() };
    expect(got(opened)).toBe('request');
    expect(got({ ...opened, options: [option('campaigns')] })).toBeNull();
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
  it('is never the same message two days running, the verify deadline apart', () => {
    for (const m of NUDGE_MESSAGES.filter((x) => x.group !== 'collab')) {
      const next = got({ options: [option(m.key, 's')], history: [past(m.key, 1, { subject: 'other' })] });
      expect(next, m.key).toBe(m.key === 'verify_deadline' ? m.key : null);
    }
  });
  it('slows down for people who do not react', () => {
    const ignored = (n: number, first: number) => Array.from({ length: n }, (_, i) => past('campaigns', first + i, { answered: false }));
    expect([0, 2, 3, 6, 7, 20].map((n) => nudgeSlowdown(ignored(n, 1)))).toEqual([1, 1, 2, 2, 7, 7]);
    const turn = { options: [option('turn', '1:x')] };
    expect(got({ ...turn, history: ignored(3, 1) })).toBeNull();
    expect(got({ ...turn, history: ignored(3, 2) })).toBe('turn');
    expect(got({ ...turn, history: ignored(7, 6) })).toBeNull();
    expect(got({ ...turn, history: ignored(7, 7) })).toBe('turn');
    // A brand waiting for an answer is still said.
    expect(got({ history: ignored(7, 1) })).toBe('request');
    // One reaction and they are back to normal.
    expect(nudgeSlowdown([past('star', 1), ...ignored(9, 2)])).toBe(1);
  });
  it('for anyone who opted out or is suspended, even by hand', () => {
    for (const p of [{ opted_out: true }, { suspended: true }]) expect(pickNudge(person(p), rules(), NOW, { byHand: true }).pick).toBeNull();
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
    const p = person({ told_today: 'reminder', history: [past('request', 0, { subject: 'r1' })] });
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
    expect(pickNudge(person(), rules({ holdout_percent: 50 }), NOW).pick?.held).toBe(isHeldBack(person(), 50));
    const all = rules({ holdout_percent: 100 });
    expect(pickNudge(person(), all, NOW).pick?.held).toBe(true);
    expect(pickNudge(person({ test: true }), all, NOW).pick?.held).toBe(false);
    expect(pickNudge(person({ options: [option('collab_today')] }), all, NOW).pick?.held).toBe(false);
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
  it('written by the team are used, and checked first', () => {
    expect(nudgeText('request', 0, { count: 1, brand: 'Chai Co' }, { one: [['Say hi to {brand}', 'They asked.']] })?.title).toBe('Say hi to Chai Co');
    expect(nudgeWordsProblem('request', { one: [['Hi {name}', 'x']] })).toMatch(/\{brand\}/);
    expect(nudgeWordsProblem('request', { one: [['Hi {brand', 'x']] })).toBeTruthy();
    expect(nudgeWordsProblem('request', { one: [] })).toBeTruthy();
    expect(nudgeWordsProblem('request', { one: [['x'.repeat(46), 'y']] })).toMatch(/too long/);
    expect(nudgeWordsProblem('unread', { one: [['a', 'b']], many: [['a', 'b']] })).toBeTruthy();
  });
});

describe('the database and the list agree (migrations 285 and 287)', () => {
  const sql = readFileSync(join(__dirname, '../../../../supabase/migrations/285_reminder_system.sql'), 'utf8');
  const added = readFileSync(join(__dirname, '../../../../supabase/migrations/287_reminder_share_link.sql'), 'utf8');
  const keys = NUDGE_MESSAGES.map((m) => m.key);
  it('every message has facts behind it, and every goal is measured', () => {
    const facts = sql.slice(sql.indexOf('options AS ('), sql.indexOf('-- ── 4.')) + added;
    const goals = sql.slice(sql.indexOf('FUNCTION public.nudge_goal_met'), sql.indexOf('-- Every 10 minutes')) + added.slice(added.indexOf("'nudge_goal_met'"));
    for (const k of keys) {
      if (k !== 'turn') expect(facts, k).toContain(k.startsWith('collab_') ? "'collab_'" : `'${k}'`);
      if (!['viewed', 'streak', 'star'].includes(k)) expect(goals, k).toMatch(k.startsWith('collab_') ? /'collab%'/ : k.startsWith('verify') ? /'verify%'/ : new RegExp(`'${k}'`));
    }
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
