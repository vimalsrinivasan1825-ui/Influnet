import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/feature-flags', () => ({ flagFresh: vi.fn(), vendorEnabled: () => true }));
vi.mock('@/lib/stream', () => ({ getStreamClient: () => ({ getAppSettings: async () => ({}) }) }));

import { azureToken, type Context } from '@/lib/service-summary/readers';
import { builds, liveChecks, readLive, server } from '@/lib/service-summary/live';

const SERVER = '/subscriptions/sub-1/resourceGroups/rg/providers/Microsoft.App/containerApps/influnet-dev';
const answer = (url: string): [number, unknown] => {
  if (url.includes('/api/health')) return [200, { status: 'healthy' }];
  if (url.startsWith('http://identity')) return [200, { access_token: 'azure-token' }];
  return [500, null];
};
const context = (reply: (url: string, init?: RequestInit) => [number, unknown] = answer, env: Context['env'] = {}): Context => ({
  now: new Date('2026-12-31T06:00:00Z'), env, plans: new Map(), quick: true,
  fetch: vi.fn(async (url: any, init?: RequestInit) => {
    const [status, body] = reply(String(url), init);
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch,
  emailsSince: async () => 0, smsSince: async () => 0, vendorOn: () => true, chat: async () => ({}),
});
const metric = (name: string, ...most: number[]) => ({ name: { value: name }, timeseries: [{ data: most.map((m) => ({ maximum: m, average: m / 2 })) }] });
const metrics = (restarts: number[], memory = [40, 50], copies = [1, 1]) =>
  ({ value: [metric('CpuPercentage', 10, 20), metric('MemoryPercentage', ...memory), metric('RestartCount', ...restarts), metric('Replicas', ...copies)] });

describe('check now', () => {
  it('one thing failing does not stop the rest, and says no address or error', async () => {
    const out = await readLive(context());
    expect(out.sites.map((s) => s.state)).toEqual(['working', 'working']);
    expect(out.builds).toEqual([{ key: 'builds', name: 'Builds (GitHub)', state: 'could_not_check' }]);
    expect(out.servers[0].state).toBe('not_set_up');
    expect(JSON.stringify(out)).not.toMatch(/https?:|"[A-Za-z]*Error"|stack/);
  });

  it('a website that errors or does not answer is a problem', async () => {
    const down = await readLive(context(() => [500, { status: 'unhealthy' }]));
    expect(down.sites.every((s) => s.state === 'problem')).toBe(true);
  });

  it('asks Azure with the server identity, which has no password', async () => {
    const ctx = context(answer, { IDENTITY_ENDPOINT: 'http://identity/token', IDENTITY_HEADER: 'h' });
    expect(await azureToken(ctx)).toBe('azure-token');
    expect((ctx.fetch as any).mock.calls[0][1].headers).toEqual({ 'X-IDENTITY-HEADER': 'h' });
  });

  it('a restart is a rise in the count, not the count itself', async () => {
    const read = (m: unknown) => server(context(() => [200, m]), SERVER, async () => 't');
    expect((await read(metrics([3, 3]))).state).toBe('working');
    expect((await read(metrics([3, 4]))).state).toBe('problem');
    expect((await read(metrics([0, 0], [40, 95]))).state).toBe('problem');
    expect((await read(metrics([0, 0], [40, 50], [1, 0]))).state).toBe('off');
  });

  it('never sends the Azure key to an address that is not a server of ours', async () => {
    const env = { IDENTITY_ENDPOINT: 'http://identity/token', IDENTITY_HEADER: 'h', AZURE_SERVERS: '.evil.example/x, @evil.example' };
    const ctx = context(answer, env);
    expect((await readLive(ctx)).servers[0].state).toBe('not_set_up');
    expect((ctx.fetch as any).mock.calls.some(([u]: [string]) => u.includes('evil'))).toBe(false);
  });

  it('reads the newest build of each kind and passes over cancelled ones', async () => {
    const run = (file: string, conclusion: string | null, status = 'completed') => ({ path: `.github/workflows/${file}`, conclusion, status, updated_at: '2026-12-31T05:00:00Z' });
    const runs = [run('ci.yml', 'cancelled'), run('ci.yml', 'failure'), run('ci.yml', 'success'), run('deploy-dev.yml', null, 'in_progress')];
    const out = await builds(context(() => [200, { workflow_runs: runs }]));
    expect(out.map((r) => [r.key, r.state])).toEqual([['deploy-dev.yml', 'working'], ['ci.yml', 'problem']]);
  });
});

describe('the one-minute answer', () => {
  beforeEach(() => vi.unstubAllGlobals());
  it('asks nobody twice', async () => {
    const calls = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', calls);
    const db = { from: () => ({ select: async () => ({ data: [], error: null }) }), rpc: async () => ({ data: null, error: { message: 'x' } }) } as any;
    const first = await liveChecks(db);
    const asked = calls.mock.calls.length;
    expect(await liveChecks(db)).toBe(first);
    expect(calls.mock.calls.length).toBe(asked);
  });
});
