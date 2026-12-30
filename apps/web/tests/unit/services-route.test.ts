import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  run: { current: { id: 7, mode: 'on', maxPeople: 25 } as any },
  finish: vi.fn(),
  post: vi.fn(async () => true),
  set: vi.fn(() => true),
  rows: vi.fn(async () => [{ key: 'a', name: 'A', state: 'working' }, { key: 'b', name: 'B', state: 'not_set_up' }]),
}));
vi.mock('@/lib/cron-auth', () => ({ cronAuthorized: (r: Request) => r.headers.get('authorization') === 'Bearer secret' }));
vi.mock('@/lib/first-collab', () => ({ engageAuthorized: async () => false }));
vi.mock('@/lib/supabase/service', () => ({ serviceRoleClient: () => ({}) }));
vi.mock('@/lib/api', () => ({ jsonError: (status: number, error: string) => Response.json({ error }, { status }) }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/job-runs', async (original) => ({ ...(await original<object>()), startRun: async () => h.run.current, finishRun: h.finish }));
vi.mock('@/lib/service-summary', () => ({
  serviceRows: h.rows,
  needsAttention: (r: { state: string }) => r.state === 'problem',
  summaryCard: () => ({ type: 'AdaptiveCard' }),
}));
vi.mock('@/lib/teams', () => ({ postTeamsCard: h.post, teamsChannelSet: h.set }));

import { POST } from '@/app/api/cron/services/route';

const call = (auth = 'Bearer secret') => POST(new Request('http://x/api/cron/services', { method: 'POST', headers: { authorization: auth } }));

describe('POST /api/cron/services', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.run.current = { id: 7, mode: 'on', maxPeople: 25 };
  });
  afterEach(() => vi.unstubAllEnvs());

  it('answers nobody else', async () => {
    expect((await call('Bearer wrong')).status).toBe(404);
    expect(h.rows).not.toHaveBeenCalled();
  });

  it('posts the card and records counts only', async () => {
    expect((await call()).status).toBe(200);
    expect(h.post).toHaveBeenCalledWith('daily', { type: 'AdaptiveCard' });
    expect(h.finish.mock.calls[0].slice(2)).toEqual(['ok', { services: 2, need_attention: 0, cannot_check_yet: 1, posted: 1 }]);
  });

  it('posts nothing in a dry run, here or on a server that only records', async () => {
    h.run.current = { id: 7, mode: 'dry_run', maxPeople: 25 };
    await call();
    vi.stubEnv('BROADCAST_DRY_RUN', 'true');
    h.run.current = { id: 8, mode: 'on', maxPeople: 25 };
    await call();
    expect(h.post).not.toHaveBeenCalled();
  });

  it('does nothing when switched off or already done, and nothing it cannot record', async () => {
    for (const [run, status] of [[null, 200], [{ id: null, mode: 'off' }, 200], [undefined, 500]] as const) {
      h.run.current = run;
      expect((await call()).status).toBe(status);
    }
    expect(h.rows).not.toHaveBeenCalled();
  });

  it('is blocked, not failed, with no channel address', async () => {
    h.set.mockReturnValueOnce(false);
    expect((await call()).status).toBe(200);
    expect(h.finish.mock.calls[0][2]).toBe('blocked');
  });

  it('answers 500 when Teams refuses the card', async () => {
    h.post.mockResolvedValueOnce(false);
    expect((await call()).status).toBe(500);
    expect(h.finish.mock.calls[0][2]).toBe('failed');
  });
});
