import { describe, expect, it } from 'vitest';
import {
  cleanCollabCopy, COLLAB_ART, COLLAB_SCREENS, COLLAB_TEXT, COLLAB_TEXT_KEYS, collabSay, collabTextProblem, firstCollabCard,
  type CollabTextKey, type FirstCollab, type FirstCollabTerms,
} from '@influnet/core';
import { COLLAB_SITUATIONS, sampleState } from '@/lib/collab-sample';

const terms: FirstCollabTerms = { min_followers: 10_000, post_days: 14, reward_months: 12, grace_days: 2, pro_price: '₹999 a month' };
const c: FirstCollab = {
  status: 'planned', attempt: 1, followers: 14_200, goal_views: 5000, offered_at: '', seen_at: null, accepted_at: null, post_by: null, idea: 'day', post_on: '2026-12-30',
  reel_url: null, reel_checks: null, posted_at: null, count_until: null, views: 3180, proof_status: null, proof_views: null, proof_note: null, reward_until: null, reward_manual: false, reel_due_at: '2027-01-03T06:00:00Z',
};
const withText = (text: Partial<Record<CollabTextKey, string>>): FirstCollabTerms => ({ ...terms, copy: { text, art: {} } });
const BASE = 'https://db.example/storage/v1/object/public/app-images/';

describe('the built-in words', () => {
  it('fit their own rules, can all be filled in, and belong to a screen that is shown', () => {
    const screens = new Set(COLLAB_SCREENS.map((s) => s.key));
    for (const k of COLLAB_TEXT_KEYS) {
      expect(collabTextProblem(k, COLLAB_TEXT[k].text), k).toBeNull();
      expect(collabSay(terms, k, c), k).toMatch(/\S/);
      expect(collabSay(terms, k, c), k).not.toMatch(/[{}]|undefined|NaN/);
      expect(screens.has(COLLAB_TEXT[k].screen)).toBe(true);
    }
  });
  it('leave the price out when nobody told it', () => expect(collabSay({ ...terms, pro_price: undefined }, 'reward_price', c)).toBe(''));
});

describe('a changed text', () => {
  it('is shown everywhere it is used, filled in for the person', () => {
    expect(collabSay(withText({ offer_title: 'Hello, {followers} fans' }), 'offer_title', c)).toBe('Hello, 14.2K fans');
    expect(firstCollabCard({ ...c, status: 'offered' }, withText({ card_offered: 'New collab' }), '2026-12-29').title).toBe('New collab');
    expect(firstCollabCard({ ...c, status: 'planned' }, withText({ idea_day: 'My day' }), '2026-12-29').body).toBe('My day');
  });
  it('falls back to the built-in one when it is empty or cannot be filled in', () => {
    for (const bad of ['', '   ', '{nothing} here', '{day} is the day']) expect(collabSay(withText({ offer_title: bad }), 'offer_title', { ...c, post_on: null }), bad).toBe(COLLAB_TEXT.offer_title.text);
  });
});

describe('what the team may type', () => {
  it('says what is wrong in words', () => {
    expect(collabTextProblem('offer_yes', 'x'.repeat(29))).toMatch(/Too long/);
    expect(collabTextProblem('offer_title', 'Hi {name}')).toMatch(/not a name/);
    expect(collabTextProblem('offer_title', 'Hi {constructor}')).toMatch(/not a name/);
    expect(collabTextProblem('offer_title', 'You post on {day}')).toMatch(/not known on this screen/);
    expect(collabTextProblem('offer_title', 'Reach {goal')).toMatch(/not closed/);
    expect(collabTextProblem('do_body', 'Post a reel about Influnet')).toMatch(/Keep #ad/);
    expect(collabTextProblem('idea_day', '{idea}')).toBeTruthy();
  });
  it('is kept only where it differs, and a bad entry never comes through', () => {
    const { copy } = cleanCollabCopy({ text: { offer_title: ' New ', offer_yes: COLLAB_TEXT.offer_yes.text, do_title: '', nope: 'x', __proto__: 'x', must_ad: 'no label', later_title: 7 }, art: { won: `${BASE}first-collab/a.webp`, missed: 'https://evil.example/a.png', nope: `${BASE}a.png` } }, BASE);
    expect(copy).toEqual({ text: { offer_title: 'New' }, art: { won: `${BASE}first-collab/a.webp` } });
  });
  it('is refused with a reason when it is being published', () => {
    expect(cleanCollabCopy({ text: { must_ad: 'no label' }, art: {} }, BASE, true).problem).toMatch(/Must 3: Keep #ad/);
    expect(cleanCollabCopy({ text: {}, art: { won: 'https://evil.example/a.png' } }, BASE, true).problem).toMatch(/not uploaded here/);
    expect(cleanCollabCopy({ text: { offer_title: 'New' }, art: {} }, BASE, true).problem).toBeNull();
    for (const junk of [null, 'x', [], { text: [], art: 3 }]) expect(cleanCollabCopy(junk, BASE, true)).toEqual({ copy: { text: {}, art: {} }, problem: null });
  });
});

describe('the preview', () => {
  it('has made-up data for every screen and situation', () => {
    for (const s of COLLAB_SCREENS) for (const { key } of COLLAB_SITUATIONS[s.key] ?? [{ key: '' }]) {
      const state = sampleState(s.key, key, terms, { text: {}, art: {} });
      expect(!!state.collab, s.key).toBe(s.key !== 'locked');
      for (const k of COLLAB_TEXT_KEYS.filter((x) => COLLAB_TEXT[x].screen === s.key && s.key !== 'card')) expect(collabSay(state.terms, k, state.collab ?? { followers: state.locked?.followers ?? 0 }), `${s.key} ${k}`).not.toBe('');
    }
    expect(Object.keys(COLLAB_ART).sort()).toEqual(['accepted', 'counting', 'missed', 'offered', 'planned', 'won']);
  });
});
