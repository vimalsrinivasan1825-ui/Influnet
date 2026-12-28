import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/rate-limit-log', () => ({ recordRateLimitHit: vi.fn() }));
vi.mock('@/lib/feature-flags', () => ({ vendorEnabled: () => true, flag: () => true }));

import { __resetBreakers } from '@/lib/circuit-breaker';
import { getInstagramUser } from '@/lib/apify-instagram';
import { runActor } from '@/lib/social/apify';
import { enforceLookupLimit, PER_HANDLE_HOURLY, PER_NETWORK_DAILY } from '@/lib/social/lookup-guard';
import { GET as preview } from '@/app/api/auth/social-preview/route';
import { POST as verifyBio } from '@/app/api/auth/verify-instagram-bio/route';

let ip = 0;
const from = (addr: string) => ({ headers: { 'x-forwarded-for': addr } });
const freshIp = () => `10.0.0.${++ip}`;

describe('when Apify has run out', () => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 403 }));

  beforeEach(() => {
    __resetBreakers();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('APIFY_TOKEN', 'test-token');
    vi.stubEnv('VERIFICATION_PROVIDER', 'apify');
  });

  it('stays a provider error after the breaker opens, for both callers', async () => {
    for (let i = 0; i < 4; i++) await getInstagramUser('someone').catch(() => {});
    fetchMock.mockClear();
    await expect(getInstagramUser('someone')).rejects.toMatchObject({ name: 'HikerApiError', kind: 'network' });
    await expect(runActor('facebook', 'a~b', {})).rejects.toMatchObject({
      name: 'SocialProviderError',
      kind: 'network',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers signup with a clear 503 every time, never a 500', async () => {
    for (let i = 0; i < 6; i++) {
      const res = await preview(
        new Request(`http://x/api/auth/social-preview?platform=instagram&handle=down${i}`, from(freshIp())),
      );
      const body = await res.json();
      expect(res.status).toBe(503);
      expect(body.status).toBe('error');
      expect(body.message).toMatch(/temporarily unavailable/);
      expect(body.manual).toBe(true);
    }
    const res = await verifyBio(
      new Request('http://x', {
        method: 'POST',
        body: JSON.stringify({ handle: 'down', username: 'someone' }),
        ...from(freshIp()),
      }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ manual: true, message: expect.stringMatching(/temporarily unavailable/) });
  });
});

describe('when checks work', () => {
  it('does not offer to skip the check for an account that is not there', async () => {
    __resetBreakers();
    vi.stubEnv('APIFY_TOKEN', 'test-token');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 201 })));
    const res = await preview(new Request('http://x/api?platform=instagram&handle=nobodyhere', from(freshIp())));
    expect(res.status).toBe(404);
    expect((await res.json()).manual).toBeUndefined();
  });
});

describe('lookup limits', () => {
  const ask = (handle: string, addr: string, scope = 'preview') =>
    enforceLookupLimit(new Request('http://x', from(addr)), { scope, platform: 'instagram', handle });

  it('stops one handle being checked repeatedly, however it is typed', async () => {
    for (let i = 0; i < PER_HANDLE_HOURLY; i++) expect(await ask('repeat', freshIp())).toBeNull();
    const res = await ask('@Repeat', freshIp());
    expect(res?.status).toBe(429);
    const body = await res!.json();
    expect(body).toMatchObject({ status: 'error', message: expect.stringMatching(/hour/) });
    expect(body.manual).toBeUndefined();
    // Someone else, and the same person's link check, are unaffected.
    expect(await ask('other', freshIp())).toBeNull();
    expect(await ask('repeat', freshIp(), 'bio')).toBeNull();
  });

  it('stops one network working through many handles', async () => {
    const addr = freshIp();
    for (let i = 0; i < PER_NETWORK_DAILY; i++) expect(await ask(`many${i}`, addr)).toBeNull();
    expect((await ask('onemore', addr))?.status).toBe(429);
    expect(await ask('onemore', freshIp())).toBeNull();
  });
});
