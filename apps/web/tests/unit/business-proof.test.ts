import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUSINESS_PAPERS, businessCheckDue, businessProofs, businessStep, businessStepText, dueDay, dueState, mapLink } from '@influnet/core';

const GST = '27ABCFP1234K1Z5';
const ist = (s: string) => new Date(`${s}+05:30`);

describe('what is enough', () => {
  it('one registration paper alone', () => expect(businessProofs({ paper: true })).toMatchObject({ enough: true, more: 0 }));
  it('nothing, or one other thing, is not', () => {
    expect(businessProofs({})).toMatchObject({ enough: false, more: 2 });
    expect(businessProofs({ gst_number: GST })).toMatchObject({ enough: false, more: 1 });
  });
  it('any two others', () => {
    expect(businessProofs({ gst_number: GST, place: true }).enough).toBe(true);
    expect(businessProofs({ photo: true, instagram_handle: '@shop' }).enough).toBe(true);
  });
  it('a website and an Instagram together count once: both are only typed', () =>
    expect(businessProofs({ website: 'shop.in', instagram_handle: 'shop' })).toMatchObject({ enough: false, more: 1 }));
  it('a confirmed email counts only on the company domain', () => {
    expect(businessProofs({ website: 'shop.in', confirmed_email: 'me@shop.in' }).enough).toBe(true);
    expect(businessProofs({ website: 'shop.in', confirmed_email: 'me@gmail.com' }).enough).toBe(false);
  });
  it('an email typed as the website, or a wrong GST number, is nothing', () =>
    expect(businessProofs({ website: 'https://name@gmail.com', gst_number: '123' }).done).toMatchObject({ online: false, gst: false }));
});

describe('the promise of two working days', () => {
  const due = (s: string) => dueDay(businessCheckDue(ist(s)).toISOString());
  it('skips Saturday and Sunday', () => {
    expect(due('2027-01-04T10:00')).toBe('Wednesday 6 January');
    expect(due('2027-01-01T23:30')).toBe('Tuesday 5 January');
    expect(due('2027-01-02T09:00')).toBe('Tuesday 5 January');
    expect(due('2027-01-03T00:10')).toBe('Tuesday 5 January');
  });
  it('ends at 7 in the evening in India', () =>
    expect(businessCheckDue(ist('2027-01-04T10:00')).toISOString()).toBe('2027-01-06T13:30:00.000Z'));
  it('tells the team what is close and what is late', () => {
    const at = businessCheckDue(ist('2027-01-04T10:00')).toISOString();
    expect(dueState(at, +ist('2027-01-05T20:00'))).toBe('ok');
    expect(dueState(at, +ist('2027-01-06T00:05'))).toBe('today');
    expect(dueState(at, +ist('2027-01-06T19:01'))).toBe('late');
  });
});

it('approval decides the step, the check only what happens while waiting', () => {
  expect(businessStep('approved', 'sent')).toBe('verified');
  expect(businessStep('pending_review', null)).toBe('open');
  expect(businessStep('rejected', 'open')).toBe('rejected');
  expect(businessStep('rejected', 'sent')).toBe('sent');
});

it('takes links from a maps app and nothing else', () => {
  expect(mapLink('My shop https://maps.app.goo.gl/AbC123')).toBe('https://maps.app.goo.gl/AbC123');
  expect(mapLink('https://www.google.com/maps/place/x/@12.9,77.5')).toContain('/maps/place/x');
  for (const bad of ['', 'https://www.google.com/url?q=https://evil.test', 'https://evil.test/maps', 'javascript:alert(1)', 'https://goo.gl/abc'])
    expect(mapLink(bad), bad).toBeNull();
});

it('no long dashes in what people read, and the papers match the database', () => {
  for (const step of ['open', 'sent', 'fix', 'verified', 'rejected'] as const)
    expect(JSON.stringify(businessStepText({ step }))).not.toMatch(/[—–]/);
  const sql = readFileSync(join(process.cwd(), '../../supabase/migrations/301_business_checks.sql'), 'utf8');
  const list = sql.match(/paper_type IN \(([^)]+)\)/)![1].match(/\w+/g);
  expect(list).toEqual(BUSINESS_PAPERS.map((p) => p.key));
});
