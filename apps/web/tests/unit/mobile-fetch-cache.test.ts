import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * apps/mobile/lib/fetch-cache.ts decides when the app may skip a request. The
 * costly mistakes are all here: showing old data after a change, and showing one
 * account's data to the next.
 */
const disk = vi.hoisted(() => ({ user: 'u1' as string | null, writes: [] as string[] }));
vi.mock('../../../mobile/lib/boot-cache', () => ({
  snapshotUser: () => disk.user,
  writeSnapshot: (_u: string, key: string) => disk.writes.push(key),
}));

// Variables, so the web type check does not follow them into the mobile app.
const CACHE = '../../../mobile/lib/fetch-cache';
const CLIENT = '../../../../packages/api/src/client';

const ok = <T,>(data: T) => ({ ok: true, status: 200, error: null, data });
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('mobile fetch cache', () => {
  let c: any;
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    disk.user = 'u1';
    disk.writes = [];
    c = await import(/* @vite-ignore */ CACHE);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is fresh only inside the time for that screen', async () => {
    await c.fetchShared('projects', async () => ok(1));
    await c.fetchShared('home', async () => ok(1));
    vi.advanceTimersByTime(29_000);
    expect(c.isFetchFresh('projects')).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(c.isFetchFresh('projects')).toBe(false);
    expect(c.isFetchFresh('home')).toBe(true);
  });

  it.each(['project:1', 'stage:1', 'project-payments:1', 'verification-pipeline', 'something-new'])(
    'always asks again for %s',
    async (key) => {
      await c.fetchShared(key, async () => ok(1));
      expect(c.peekFetchCache(key)).toBe(1);
      expect(c.isFetchFresh(key)).toBe(false);
    },
  );

  it('shares one request, unless forced', async () => {
    const d = deferred<any>();
    const ask = vi.fn(() => d.promise);
    const both = Promise.all([c.fetchShared('home', ask), c.fetchShared('home', ask)]);
    expect(ask).toHaveBeenCalledTimes(1);
    void c.fetchShared('home', ask, { force: true });
    expect(ask).toHaveBeenCalledTimes(2);
    d.resolve(ok('x'));
    expect((await both).map((r: any) => r.data)).toEqual(['x', 'x']);
  });

  it('a slower, older answer never replaces a newer one', async () => {
    const old = deferred<any>();
    const first = c.fetchShared('requests', () => old.promise);
    await c.fetchShared('requests', async () => ok('new'), { force: true });
    old.resolve(ok('old'));
    await first;
    expect(c.peekFetchCache('requests')).toBe('new');
  });

  it('a write ends the freshness but keeps the copy on screen', async () => {
    await c.fetchShared('home', async () => ok('x'));
    c.noteWrite('/api/collabs');
    expect(c.isFetchFresh('home')).toBe(false);
    expect(c.peekFetchCache('home')).toBe('x');
  });

  it('an answer sent for before a write is not trusted after it, and is not joined', async () => {
    const d = deferred<any>();
    const ask = vi.fn(() => d.promise);
    const first = c.fetchShared('home', ask);
    c.noteWrite('/api/collabs');
    d.resolve(ok('before'));
    await first;
    expect(c.isFetchFresh('home')).toBe(false);

    const slow = deferred<any>();
    const again = vi.fn(() => slow.promise);
    void c.fetchShared('home', again);
    c.noteWrite('/api/collabs');
    void c.fetchShared('home', again);
    expect(again).toHaveBeenCalledTimes(2);
  });

  it('housekeeping writes do not', async () => {
    await c.fetchShared('home', async () => ok('x'));
    for (const p of ['/api/profile/push-token', '/api/stream/token', '/api/level-up/check-in']) c.noteWrite(p);
    expect(c.isFetchFresh('home')).toBe(true);
    c.noteWrite('/api/profile');
    expect(c.isFetchFresh('home')).toBe(false);
  });

  it('a change made on screen survives an answer already on its way', async () => {
    const d = deferred<any>();
    const first = c.fetchShared('portfolio', () => d.promise);
    c.writeFetchCache('portfolio', 'mine');
    d.resolve(ok('server'));
    await first;
    expect(c.peekFetchCache('portfolio')).toBe('mine');
  });

  it('nothing from one account reaches the next', async () => {
    const d = deferred<any>();
    const epoch = c.fetchCacheEpoch();
    const first = c.fetchShared('home', () => d.promise);
    c.clearFetchCache();
    d.resolve(ok('u1 data'));
    await first;
    c.seedFetchCache('projects', 'u1 snapshot', epoch);
    expect(c.hasFetchCache('home')).toBe(false);
    expect(c.hasFetchCache('projects')).toBe(false);
    expect(disk.writes).toEqual([]);
  });

  it('a failure is not saved, and a seed is always checked with the server', async () => {
    await c.fetchShared('home', async () => {
      throw new Error('down');
    });
    expect(c.hasFetchCache('home')).toBe(false);
    c.seedFetchCache('home', 'last launch');
    expect(c.peekFetchCache('home')).toBe('last launch');
    expect(c.isFetchFresh('home')).toBe(false);
  });

  it('only the main lists go to disk', async () => {
    for (const k of ['home', 'projects', 'project-payments:1', 'profile-full']) await c.fetchShared(k, async () => ok(1));
    expect(disk.writes).toEqual(['home', 'projects']);
  });

  it('the API client reports writes, lost answers included, but not reads or refusals', async () => {
    const { createApiClient } = (await import(/* @vite-ignore */ CLIENT)) as any;
    const seen: string[] = [];
    const api = createApiClient({ getToken: async () => 't', onWrite: (p: string) => seen.push(p) });
    const reply = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));
    reply(200);
    await api.get('/read');
    await api.patch('/saved', {});
    reply(409);
    await api.post('/refused', {});
    reply(502);
    await api.post('/unsure', {});
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    await api.del('/lost');
    expect(seen).toEqual(['/saved', '/unsure', '/lost']);
  });
});
