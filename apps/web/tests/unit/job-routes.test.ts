import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  engage: vi.fn(async (): Promise<Record<string, number>> => ({ returned: 0, offers: 1, nudges: 2, failed: 0 })),
  cycle: vi.fn(async () => ({
    dryRun: false, due: 1, enqueued: 1, push: { claimed: 1, sent: 1, errors: 0, requeued: 0 },
    inApp: { delivered: 0 }, email: { sent: 0, skipped: 0 }, receipts: { checked: 0, delivered: 0, errors: 0 }, runsUpdated: 1,
  })),
  flush: vi.fn(async () => ({ sent: 0, seen: 0, bundled: 0, held: 0 })),
  admin: { current: null as any },
}));
vi.mock('@/lib/first-collab', () => ({
  engage: h.engage,
  engageAuthorized: async (r: Request) => r.headers.get('authorization') === 'Bearer timer',
}));
vi.mock('@/lib/broadcasts', () => ({ runBroadcastCycle: h.cycle }));
vi.mock('@/lib/email/outbox', () => ({ flushEmailOutbox: h.flush }));
vi.mock('@/lib/supabase/service', () => ({ serviceRoleClient: () => h.admin.current }));
vi.mock('@/lib/feature-flags', () => ({ flagFresh: async () => true, vendorEnabled: () => true }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => h.admin.current }));

import { POST as engageRoute } from '@/app/api/cron/engage/route';
import { POST as broadcastRoute } from '@/app/api/cron/broadcasts/route';
import { startEmailOutboxTicker } from '@/lib/email/outbox-ticker';

function db(recording = true) {
  const rpc = vi.fn(async (name: string, args?: any) =>
    recording
      ? { data: name === 'job_run_start' ? { id: args.p_run ?? 1, mode: null, max_people: null } : null, error: null }
      : { data: null, error: { message: 'no such function' } },
  );
  h.admin.current = { rpc };
  return rpc;
}

const call = (route: (r: Request) => Promise<Response>, token: string, body?: unknown) =>
  route(new Request('http://x', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined }));

describe('recording the broadcast and engine runs', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 's');
    for (const f of [h.engage, h.cycle, h.flush]) f.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('records a broadcast cycle on the row the timer made', async () => {
    const rpc = db();
    expect((await call(broadcastRoute, 'timer', { run: 7 })).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('job_run_start', { p_job: 'broadcasts', p_run: 7, p_source: 'timer' });
    expect(rpc).toHaveBeenCalledWith('job_run_finish', expect.objectContaining({ p_run: 7, p_status: 'ok' }));
  });

  it('still sends broadcasts when the record cannot be written', async () => {
    db(false);
    expect((await call(broadcastRoute, 's')).status).toBe(200);
    expect(h.cycle).toHaveBeenCalledTimes(1);
  });

  it('marks an engine run with a failed step partial, and answers 500 as before', async () => {
    const rpc = db();
    h.engage.mockResolvedValueOnce({ returned: 0, offers: 0, nudges: 0, failed: 1 });
    expect((await call(engageRoute, 'timer', { run: 3 })).status).toBe(500);
    expect(rpc).toHaveBeenCalledWith('job_run_finish', expect.objectContaining({ p_run: 3, p_status: 'partial' }));
  });

  it('refuses a caller without a token', async () => {
    db();
    expect((await call(engageRoute, 'nope')).status).toBe(404);
    expect((await call(broadcastRoute, 'nope')).status).toBe(404);
    expect(h.engage).not.toHaveBeenCalled();
    expect(h.cycle).not.toHaveBeenCalled();
  });

  it('gives a sign of life each minute, and says when the send failed', async () => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'k');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = db();
    startEmailOutboxTicker();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rpc).toHaveBeenLastCalledWith('job_beat', { p_job: 'email_outbox', p_ok: true, p_detail: { email_on: true } });
    h.flush.mockRejectedValueOnce(new Error('down'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rpc).toHaveBeenLastCalledWith('job_beat', { p_job: 'email_outbox', p_ok: false, p_detail: { email_on: true } });
  });
});
