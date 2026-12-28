import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captureException = vi.hoisted(() => vi.fn());
vi.mock('@/lib/observability', () => ({ captureException }));
vi.mock('@/lib/feature-flags', () => ({ vendorEnabled: () => true, flag: () => true }));

import { __resetApifyKeys, isApifyConfigured, KEY_REST_MS } from '@/lib/apify-keys';
import { __resetBreakers } from '@/lib/circuit-breaker';
import { getInstagramUser } from '@/lib/apify-instagram';
import { runActor } from '@/lib/social/apify';

/** What each key answers, and which keys were used, in order. */
let answers: Record<string, () => Response>;
let used: string[];
const ok = () => new Response(JSON.stringify([{ id: '1', username: 'someone', followersCount: 5 }]), { status: 201 });
const refuse = (status: number) => () => new Response('{}', { status });

beforeEach(() => {
  __resetApifyKeys();
  __resetBreakers();
  captureException.mockClear();
  used = [];
  answers = { main: ok, backup: ok };
  vi.stubEnv('APIFY_TOKEN', 'main');
  vi.stubEnv('APIFY_TOKEN_BACKUP', 'backup');
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const key = new URL(url).searchParams.get('token')!;
    used.push(key);
    return answers[key]();
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('two Apify keys', () => {
  it('leaves the backup alone while the main key works', async () => {
    await getInstagramUser('someone');
    await getInstagramUser('someone');
    expect(used).toEqual(['main', 'main']);
  });

  it.each([402, 403, 401, 429])('takes over within the same lookup on a %i', async (status) => {
    answers.main = refuse(status);
    expect((await getInstagramUser('someone'))?.username).toBe('someone');
    expect(used).toEqual(['main', 'backup']);
  });

  it('works for the other platforms too', async () => {
    answers.main = refuse(403);
    expect(await runActor('facebook', 'a~b', {})).toHaveLength(1);
    expect(used).toEqual(['main', 'backup']);
  });

  it('goes straight to the backup afterwards, reports once, then returns to the main key', async () => {
    vi.useFakeTimers();
    answers.main = refuse(403);
    for (let i = 0; i < 6; i++) await getInstagramUser('someone');
    expect(used).toEqual(['main', ...Array(6).fill('backup')]);
    expect(captureException).toHaveBeenCalledTimes(1);
    answers.main = ok;
    vi.advanceTimersByTime(KEY_REST_MS + 1);
    used = [];
    await getInstagramUser('someone');
    expect(used).toEqual(['main']);
  });

  it('does not pay twice for a failure that is not about the key', async () => {
    answers.main = refuse(408);
    await expect(getInstagramUser('someone')).rejects.toMatchObject({ kind: 'network' });
    answers.main = () => new Response('[]', { status: 201 });
    expect(await getInstagramUser('nobody')).toBeNull();
    expect(used).toEqual(['main', 'main']);
  });

  it('fails as before when both are refused, and never reports a key', async () => {
    answers = { main: refuse(403), backup: refuse(403) };
    await expect(getInstagramUser('someone')).rejects.toMatchObject({ name: 'HikerApiError', kind: 'insufficient_funds' });
    expect(used).toEqual(['main', 'backup']);
    expect(JSON.stringify(captureException.mock.calls.map((c) => c[1]))).not.toMatch(/token/);
  });

  it('runs on either key alone', async () => {
    vi.stubEnv('APIFY_TOKEN', '');
    expect(isApifyConfigured()).toBe(true);
    await getInstagramUser('someone');
    expect(used).toEqual(['backup']);
    vi.stubEnv('APIFY_TOKEN_BACKUP', ' ');
    expect(isApifyConfigured()).toBe(false);
  });
});
