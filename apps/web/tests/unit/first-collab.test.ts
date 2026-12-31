import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkReel, collabChat, collabHelpOpen, collabLetter, COLLAB_QUESTIONS, collabQuestion, dayLabel, firstCollabCard, followersShort, indiaDay, NUDGE_REASONS, nudgeText, parseReelLink, QUICK_QUESTIONS,
  type FirstCollab, type FirstCollabTerms,
} from '@influnet/core';

const terms: FirstCollabTerms = { min_followers: 10_000, post_days: 14, count_days: 14, reward_months: 12, consolation_months: 1 };
const collab: FirstCollab = {
  status: 'offered', attempt: 1, followers: 14_200, goal_views: 5000, offered_at: '2026-12-27T00:00:00Z', seen_at: null, accepted_at: null, post_by: null, idea: null, post_on: null,
  reel_url: null, reel_checks: null, posted_at: null, count_until: null, views: 0, proof_status: null, proof_views: null, proof_note: null, reward_until: null, reward_manual: false,
};

describe('reel links', () => {
  it('reads every shape Instagram copies, and drops the tracking part', () => {
    for (const l of ['https://www.instagram.com/reel/DAbc_12-x/?igsh=abc', 'instagram.com/reels/DAbc_12-x', 'https://instagram.com/some.one/reel/DAbc_12-x/', ' https://www.instagram.com/p/DAbc_12-x '])
      expect(parseReelLink(l)).toEqual({ code: 'DAbc_12-x', url: 'https://www.instagram.com/reel/DAbc_12-x/' });
  });
  it('refuses anything else', () => {
    for (const l of ['', 'https://instagram.com/someone', 'https://youtube.com/shorts/abcdef', 'https://evil.com/?u=instagram.com/reel/DAbc12', 'https://instagram.com.evil.com/reel/DAbc12'])
      expect(parseReelLink(l)).toBeNull();
  });
});

describe('checkReel', () => {
  const want = { handle: 'maya', acceptedAt: '2026-12-20T00:00:00Z' };
  const ok = (r: Parameters<typeof checkReel>[0]) => Object.fromEntries(checkReel(r, want).map((k) => [k.key, k.ok]));
  it('passes a good reel', () => expect(ok({ owner: 'Maya', caption: '#ad my page on @influnet', takenAt: '2026-12-22T00:00:00Z' })).toEqual({ account: true, date: true, tag: true, ad: true }));
  it('names what is wrong', () => expect(ok({ owner: 'other', caption: 'love #adventure', takenAt: '2026-12-01T00:00:00Z' })).toEqual({ account: false, date: false, tag: false, ad: false }));
  it('says not known, never wrong, when Instagram could not be read', () => expect(ok(null)).toEqual({ account: null, date: null, tag: null, ad: null }));
});

describe('the guided chat', () => {
  it('answers every question it offers', () => {
    for (const q of COLLAB_QUESTIONS) expect(q.a(collab, terms).length).toBeGreaterThan(10);
    for (const keys of Object.values(QUICK_QUESTIONS)) for (const k of keys) expect(collabQuestion(k), k).not.toBeNull();
    expect(new Set(COLLAB_QUESTIONS.map((q) => q.key)).size).toBe(COLLAB_QUESTIONS.length);
  });
  it('is rebuilt in the order things happened, and ignores what it does not know', () => {
    const chat = collabChat({ collab, terms, trail: [{ kind: 'question', detail: 'what' }, { kind: 'accept', detail: null }, { kind: 'plan', detail: 'day 2026-12-30' }, { kind: 'new_thing', detail: null }] }, 'Maya');
    expect(chat.map((l) => l.from)).toEqual(['influnet', 'influnet', 'me', 'influnet', 'me', 'influnet', 'me', 'influnet']);
    expect(chat[1].text).toContain('5,000 views');
    expect(chat[6].text).toContain('Wed, 30 Dec');
  });
});

describe('asking for our team', () => {
  const said = (help_open?: boolean) => {
    const t = { ...terms, help_open };
    return [collabQuestion('no')!.a(collab, t), ...collabChat({ collab, terms: t, trail: [{ kind: 'later', detail: 'busy' }] }, null).map((l) => l.text)].join(' ');
  };
  it('is not offered anywhere in the words when it is off', () => expect(said(false)).not.toMatch(/our team/i));
  it('is offered when it is on, and by an older server that does not say', () => {
    expect(said(true)).toMatch(/our team/);
    expect(said()).toMatch(/our team/);
    expect([collabHelpOpen({ ...terms, help_open: false }), collabHelpOpen(terms), collabHelpOpen(undefined)]).toEqual([false, true, true]);
  });
  it('is never promised by a reminder, which cannot know', () => {
    for (const reason of NUDGE_REASONS) for (let v = 0; v < 12; v++) expect(nudgeText(reason, v, null)?.body ?? '', reason).not.toMatch(/our team contact/i);
  });
});

describe('the letter to someone whose phone cannot be reached', () => {
  const at = (p: Partial<FirstCollab>, name: string | null = 'Maya Rao') => collabLetter({ ...collab, ...p }, terms, name, '2026-12-27');
  it('has words for every step that is still open, and none for a finished one', () => {
    for (const p of [{}, { status: 'accepted' }, { status: 'planned', post_on: '2026-12-29' }, { status: 'planned', post_on: '2026-12-20' }, { status: 'planned' }, { status: 'counting' }, { status: 'missed' }] as Partial<FirstCollab>[]) {
      const l = at(p)!;
      expect(l.title.length).toBeLessThanOrEqual(120);
      expect(l.body).toMatch(/^Hi Maya, /);
      expect(`${l.title}${l.body}`).not.toMatch(/undefined|null|NaN| {2}/);
    }
    expect(at({ status: 'won' })).toBeNull();
    expect(at({ status: 'missed', attempt: 2 })).toBeNull();
  });
  it('says the right day, and greets someone without a name', () => {
    expect(at({ status: 'planned', post_on: '2026-12-29' })!.body).toContain('Tue, 29 Dec');
    expect(at({ status: 'planned', post_on: '2026-12-20' })!.title).toBe('Is your Influnet reel up?');
    expect(at({}, '  ')!.body).toMatch(/^Hi there, /);
  });
});

describe('the card', () => {
  it('knows whose move it is', () => {
    const at = (p: Partial<FirstCollab>) => firstCollabCard({ ...collab, ...p }, terms, '2026-12-27').yours;
    expect(at({})).toBe(true);
    expect(at({ status: 'planned', post_on: '2026-12-29' })).toBe(false);
    expect(at({ status: 'planned', post_on: '2026-12-27' })).toBe(true);
    expect(at({ status: 'counting', proof_status: 'pending' })).toBe(false);
    expect(at({ status: 'counting' })).toBe(true);
    expect(at({ status: 'missed', attempt: 2 })).toBe(false);
  });
  it('writes numbers and days the short way', () => {
    expect([999, 10_000, 14_250, 1_250_000].map(followersShort)).toEqual(['999', '10K', '14.2K', '1.2M']);
    expect(dayLabel('2026-12-29')).toBe('Tue, 29 Dec');
    expect(dayLabel(null)).toBe('');
    expect(indiaDay(0, Date.parse('2026-12-27T19:00:00Z'))).toBe('2026-12-28');
  });
});

describe('reminders', () => {
  const full = { count: 3, days: 4, stars: 12, goal: 5000, followers: 14_200, views: 0, days_left: 6, title: 'A very long project title that would never fit on a phone', brand: 'Acme', id: 'x', idea: 'day' };
  it('has words for every reason the database can pick', () => {
    const sql = readFileSync(join(__dirname, '../../../../supabase/migrations/224_first_collab_and_daily_nudges.sql'), 'utf8');
    const claim = sql.slice(sql.indexOf('options AS ('), sql.indexOf('scored AS ('));
    const picked = [...claim.matchAll(/\d, '([a-z]+)'(?:,| AS reason)/g)].map((m) => m[1]);
    expect(picked.length).toBeGreaterThanOrEqual(7);
    const collabSteps = ['tomorrow', 'today', 'late', 'final', 'offered', 'accepted', 'counting'].map((s) => `collab_${s}`);
    for (const r of [...picked, 'streak', 'star', ...collabSteps]) expect(NUDGE_REASONS, r).toContain(r);
  });
  it('fits a lock screen, never says undefined, and never repeats two days running', () => {
    for (const reason of NUDGE_REASONS) for (const detail of [full, { count: 1, days: 1 }, null]) {
      const lines = Array.from({ length: 12 }, (_, v) => nudgeText(reason, v, detail)!);
      for (const l of lines) {
        expect(l.title.length, `${reason}: ${l.title}`).toBeLessThanOrEqual(45);
        expect(`${l.title}${l.body}${l.link}`, reason).not.toMatch(/undefined|null|NaN/);
        expect(l.link.startsWith('/dashboard/')).toBe(true);
      }
      // The deadline's title is the days left, which change by themselves.
      if (!['collab_tomorrow', 'verify_deadline'].includes(reason)) expect(lines[0].title, reason).not.toBe(lines[1].title);
    }
  });
  it('says nothing for a reason it does not know', () => expect(nudgeText('later_reason', 0, null)).toBeNull());
});
