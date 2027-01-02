import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INVITE_STARS, INVITE_TEXT, START_TEXT, businessStepText, inviteMessage, nudgeText, starReason } from '@influnet/core';
import { INVITE_CODE } from '@/lib/brand-invites';
import { phoneAppRedirect } from '@/lib/phone-app';
import { resolveLookup } from '@/lib/search-query';

const ROOT = join(__dirname, '../../../..');
const sql = readFileSync(join(ROOT, 'supabase/migrations/303_brand_invites.sql'), 'utf8');

describe('inviting a creator who is not here', () => {
  it('pays what the words promise', () => {
    expect(sql).toContain(`'setup', ${INVITE_STARS}, 'setup:brand_invite'`);
    expect(INVITE_TEXT.body).toContain(`${INVITE_STARS} stars`);
  });
  it('is for an Instagram name, never an Influnet link or a sentence', () => {
    expect(resolveLookup('https://www.instagram.com/Priya.Travels/')?.instagram).toBe('priya.travels');
    expect(resolveLookup('@priya.travels')?.instagram).toBe('priya.travels');
    expect(resolveLookup('influnet.io/priyatravels')?.instagram ?? null).toBeNull();
    expect(resolveLookup('priya from chennai')).toBeNull();
  });
  it('stores only names the lookup can produce, and codes the page accepts', () => {
    expect(sql).toContain("handle ~ '^[a-z0-9._]{1,30}$'");
    expect(sql).toContain("code ~ '^[a-z0-9]{10}$'");
    expect(INVITE_CODE.test('abc23defgh')).toBe(true);
    expect(INVITE_CODE.test("abc' or 1=1")).toBe(false);
  });
  it('sends the link, and names the Instagram to verify', () => {
    const text = inviteMessage({ handle: 'priya.travels', url: 'https://influnet.io/join/abc23defgh' });
    expect(text).toContain('@priya.travels');
    expect(text.endsWith('https://influnet.io/join/abc23defgh')).toBe(true);
  });
  it('is kept from every signed-in client', () => {
    expect(sql).toContain('REVOKE ALL ON public.brand_invites FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
  });
  it('opens as its own page on a phone', () => {
    const at = { on: true, url: new URL('https://staging.influnet.io/join/abc23defgh'), method: 'GET', userAgent: 'iPhone', view: undefined, isRsc: false, signedIn: false };
    expect(phoneAppRedirect(at)).toBeNull();
  });
  it('explains its star', () => {
    expect(starReason({ action: 'setup', detail: { item: 'brand_invite', brand: 'Chai Co' } })).toBe('Joined after Chai Co invited you');
  });
});

describe('a business does not have to wait', () => {
  it('hears it on the card, on the check and in the reminder', () => {
    expect(START_TEXT.waiting).toMatch(/no need to wait/i);
    expect(businessStepText({ step: 'open' }).body).toMatch(/already send requests/);
    expect(nudgeText('first_request', 0, {})?.body).toMatch(/no need to wait/i);
  });
  it('is not told that verification is what starts projects', () => {
    expect(businessStepText({ step: 'verified' }).body).not.toMatch(/start your projects|shortlist/);
  });
});
