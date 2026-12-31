import { describe, expect, it } from 'vitest';
import { HELP_QUESTIONS, planSupportReply, showsAnswerButtons, supportAnswerPlace, supportAnswerText } from '@influnet/core';

const plan = (message: string, o: Partial<Parameters<typeof planSupportReply>[1]> = {}) => {
  const p = planSupportReply(message, { role: 'influencer', category: 'other', given: [], withPerson: false, ...o });
  return p.kind === 'answer' ? p.question.key : p.kind;
};

describe('what Support answers by itself', () => {
  it('the questions people really send', () => {
    for (const [said, key] of [
      ['I need a project', 'work'], ['how to get projects', 'work'], ['How can i get brand collaboration', 'work'], ['give me project', 'work'], ['Sir I need paid collaboration', 'work'], ['i want some brand deals', 'work'],
      ['how to verify my instagram', 'verify'], ['how do I change my price', 'price'], ['how to add youtube channel', 'youtube'], ['how do I delete my account', 'delete'],
    ] as const) expect(plan(said), said).toBe(key);
  });

  it('never a problem, money that went wrong, or somebody who wants a person', () => {
    for (const said of [
      'I paid but Pro is not on', 'my payment failed', 'amount debited twice', 'I want a refund', 'brand cheated me', 'this is a scam', 'app is crashing', 'verification not working',
      'please call me', 'call me 9876543210', 'I want to talk to a person', 'still pending', 'my account was suspended', 'the brand has not paid me yet', 'can’t verify my instagram', 'Someone hacked my account',
      'How do I cancel a project with a brand', 'the brand wants to pay me by cash, what do I do', 'my friend told me about this', 'Hello', 'hi', 'hello sir', 'hlo', 'good morning', '', '🙂', 'x'.repeat(400), 'how do I change my price '.repeat(10),
    ]) expect(plan(said), said).toBe('person');
  });

  it('nothing twice, nothing after three, nothing once a person is there, nothing when it is broken', () => {
    expect(plan('how do I change my price', { given: ['price'] })).toBe('person');
    expect(plan('how do I change my price', { given: ['a', 'b', 'c'] })).toBe('person');
    expect(plan('how do I change my price', { withPerson: true })).toBe('person');
    expect(plan('thanks', { given: ['price'], withPerson: true })).toBe('person');
    expect(plan('how do I change my price', { category: 'bug' })).toBe('person');
  });

  it('a brand only gets answers that are true for a brand', () => {
    expect(plan('how do I delete my account', { role: 'business' })).toBe('delete');
    for (const said of ['how do I change my price', 'I need a project', 'when will I get paid']) expect(plan(said, { role: 'business' }), said).toBe('person');
    expect(plan('how do I change my price', { role: null })).toBe('person');
  });

  it('a thank you only after an answer', () => {
    for (const said of ['ok', 'Thanks!', 'thank you so much', 'ok thanks', 'got it 👍']) expect(plan(said, { given: ['price'] }), said).toBe('thanks');
    expect(plan('thanks')).toBe('person');
    expect(plan('ok but how', { given: ['price'] })).not.toBe('thanks');
  });
});

describe('the answer', () => {
  it('always says how to reach a person, and has somewhere to go', () => {
    for (const q of HELP_QUESTIONS) {
      expect(supportAnswerText(q)).toMatch(/a person from our team will answer\.$/);
      expect(supportAnswerPlace(q.key)).toMatchObject({ label: expect.stringMatching(/^Open /), href: expect.stringMatching(/^\//) });
    }
    expect([supportAnswerPlace('thanks'), supportAnswerPlace(null), supportAnswerPlace('later-version')]).toEqual([null, null, null]);
  });
  it('has buttons only while it is the last word', () => {
    expect(showsAnswerButtons({ from_admin: true, auto_key: 'price' }, { solved: false, wait: null })).toBe(true);
    expect([showsAnswerButtons({ from_admin: true, auto_key: 'price' }, { solved: true }), showsAnswerButtons({ from_admin: true, auto_key: 'price' }, { wait: 'person' }), showsAnswerButtons({ from_admin: true }, null), showsAnswerButtons({ from_admin: false }, null), showsAnswerButtons(undefined, null)]).toEqual([false, false, false, false, false]);
  });
});
