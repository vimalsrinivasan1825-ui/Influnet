import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  notify: vi.fn(async (..._a: unknown[]) => true),
  lookup: vi.fn(async () => ({ username: 'instagram' })),
  send: vi.fn(async (..._a: unknown[]): Promise<{ sent: boolean; id?: string; reason?: string }> => ({ sent: true, id: 'r1' })),
  record: vi.fn(async (..._a: unknown[]) => {}),
  admin: { current: null as any },
}));
vi.mock('@/lib/notify', () => ({ notifyUser: h.notify }));
vi.mock('@/lib/instagram', () => ({ fetchInstagramProfile: h.lookup }));
vi.mock('@/lib/first-collab', () => ({ engageAuthorized: async (r: Request) => r.headers.get('authorization') === 'Bearer timer' }));
vi.mock('@/lib/supabase/service', () => ({ serviceRoleClient: () => h.admin.current }));
vi.mock('@/lib/email/policy', () => ({ renderAndSend: h.send, recordSent: h.record }));
vi.mock('@/lib/observability-dashboard', () => ({
  loadObservability: async () => ({ sentry: { configured: false, totals: { newIn24h: 0 } } }),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { POST } from '@/app/api/cron/maintenance/route';
import { renewalCopy } from '@/lib/renewal-reminders';

const renewal = (n: number) => ({ user_id: `u${n}`, stage: 3, period_end: '2026-03-12T05:00:00Z', days_left: 2 });

interface World {
  mode?: { reminders?: string; digest?: string };
  renewals?: number;
  verify?: number;
  fail?: string[];
  founders?: string[];
}

function world(w: World = {}) {
  const calls: [string, any][] = [];
  const rpc = vi.fn(async (name: string, args?: any) => {
    calls.push([name, args]);
    if (w.fail?.includes(name)) return { data: null, error: { message: `${name} broke` } };
    const renewals = Array.from({ length: w.renewals ?? 0 }, (_, i) => renewal(i));
    const data: Record<string, unknown> = {
      job_run_start: args && { id: args.p_run ?? 1, mode: (w.mode as any)?.[args.p_job] ?? 'off', max_people: 25 },
      job_run_finish: null,
      renewal_reminders_due: renewals,
      claim_renewal_reminders: renewals,
      instagram_verify_later_due: w.verify ?? 0,
      claim_instagram_verify_later: Array.from({ length: w.verify ?? 0 }, (_, i) => `v${i}`),
      admin_period_kpis: { signups: 3, gmv_paise: 125000 },
    };
    return { data: data[name] ?? null, error: null };
  });
  const chain = (result: unknown): any => {
    const link: any = new Proxy({}, {
      get: (_t, key) => (key === 'then' ? (f: (v: unknown) => unknown) => Promise.resolve(result).then(f) : () => link),
    });
    return link;
  };
  h.admin.current = {
    rpc,
    from: (table: string) =>
      chain(table === 'profiles' ? { data: (w.founders ?? ['f1']).map((id) => ({ id })), count: 1, error: null } : { data: [], count: 2, error: null }),
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'owner@example.test' } }, error: null }) } },
  };
  const finished = () => calls.filter(([n]) => n === 'job_run_finish').map(([, a]) => a);
  const names = () => calls.map(([n]) => n);
  return { calls, finished, names };
}

const call = async (token = 'secret-for-tests', body?: unknown) => {
  const res = await POST(
    new Request('http://x/api/cron/maintenance', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, body: (await res.json()) as any };
};

describe('POST /api/cron/maintenance', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-10T05:00:00Z')); // 10:30 in India
    vi.stubEnv('CRON_SECRET', 'secret-for-tests');
    vi.stubEnv('BROADCAST_DRY_RUN', '');
    for (const f of [h.notify, h.send, h.record, h.lookup]) f.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('answers 404 without a valid token', async () => {
    world();
    expect((await call('wrong')).status).toBe(404);
  });

  it('does nothing while both switches are off', async () => {
    const w = world();
    const res = await call();
    expect(res.body).toEqual({ reminders: { status: 'off' }, digest: { status: 'off' } });
    expect(w.names()).toEqual(['job_run_start', 'job_run_start']);
  });

  it('only counts in a dry run: claims nobody, messages nobody, spends no lookup', async () => {
    const w = world({ mode: { reminders: 'dry_run', digest: 'dry_run' }, renewals: 2, verify: 3 });
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.body.reminders.counts).toMatchObject({ renewal_due: 2, verify_later_due: 3, renewal_sent: 0 });
    expect(res.body.digest.counts).toEqual({ recipients: 1, sent: 0 });
    expect(w.names().filter((n) => n.startsWith('claim_'))).toEqual([]);
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
    expect(h.lookup).not.toHaveBeenCalled();
  });

  it('stays a dry run on a server that only records', async () => {
    vi.stubEnv('BROADCAST_DRY_RUN', 'true');
    const w = world({ mode: { reminders: 'on', digest: 'on' }, renewals: 2 });
    await call();
    expect(w.names()).not.toContain('claim_renewal_reminders');
    expect(h.send).not.toHaveBeenCalled();
  });

  it('sends to nobody when more are due than the limit', async () => {
    const w = world({ mode: { reminders: 'on' }, renewals: 20, verify: 6 });
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.body.reminders.status).toBe('blocked');
    expect(w.names().filter((n) => n.startsWith('claim_'))).toEqual([]);
    expect(h.notify).not.toHaveBeenCalled();
    expect(w.finished()[0]).toMatchObject({ p_status: 'blocked' });
  });

  it('sends nothing at night', async () => {
    vi.setSystemTime(new Date('2026-03-10T17:00:00Z')); // 22:30 in India
    world({ mode: { reminders: 'on', digest: 'on' }, renewals: 1 });
    const res = await call();
    expect([res.body.reminders.status, res.body.digest.status]).toEqual(['blocked', 'blocked']);
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });

  it('reminds with the real days left, and gives verify-later what is left of the limit', async () => {
    const w = world({ mode: { reminders: 'on' }, renewals: 2, verify: 1 });
    const res = await call();
    expect(res.body.reminders).toMatchObject({ status: 'ok', counts: { renewal_sent: 2, verify_later_sent: 1 } });
    expect(h.notify).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u0', title: 'Your Pro plan ends in 2 days' }));
    expect(w.calls).toContainEqual(['claim_renewal_reminders', { p_limit: 25 }]);
    expect(w.calls).toContainEqual(['claim_instagram_verify_later', { p_limit: 23 }]);
  });

  it('messages nobody when the run cannot be recorded', async () => {
    world({ mode: { reminders: 'on', digest: 'on' }, renewals: 1, fail: ['job_run_start'] });
    const res = await call();
    expect(res.status).toBe(500);
    expect(h.notify).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
  });

  it('answers 500 when a step fails', async () => {
    const w = world({ mode: { reminders: 'on' }, renewals: 1, verify: 1, fail: ['claim_instagram_verify_later'] });
    const res = await call();
    expect(res.status).toBe(500);
    expect(res.body.reminders.status).toBe('partial');
    expect(w.finished()[0]).toMatchObject({ p_status: 'partial' });
  });

  it('reports the whole of yesterday in India', async () => {
    const w = world({ mode: { digest: 'on' } });
    const res = await call();
    expect(res.body.digest).toMatchObject({ status: 'ok', counts: { recipients: 1, sent: 1 } });
    expect(w.calls).toContainEqual(['admin_period_kpis', { v_from: '2026-03-08T18:30:00.000Z', v_to: '2026-03-09T18:30:00.000Z' }]);
    expect(h.send).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ dateLabel: '9 March 2026', gmvRupees: '₹1,250' }),
      'owner@example.test',
      { idempotencyKey: 'admin-digest:2026-03-09:f1' },
    );
  });

  it('sends no digest of zeros when the numbers cannot be read', async () => {
    world({ mode: { digest: 'on' }, fail: ['admin_period_kpis'] });
    const res = await call();
    expect(res.status).toBe(500);
    expect(h.send).not.toHaveBeenCalled();
  });

  it('records a switched-off mail service as blocked, not as sent', async () => {
    h.send.mockResolvedValueOnce({ sent: false, reason: 'disabled' });
    world({ mode: { digest: 'on' } });
    const res = await call();
    expect(res.body.digest).toMatchObject({ status: 'blocked', error: 'Email sending is switched off on this server.' });
  });

  it('does only what the timer asked for, on the row it was given', async () => {
    const w = world({ mode: { reminders: 'on', digest: 'on' } });
    const res = await call('timer', { runs: { digest: 41 } });
    expect(Object.keys(res.body)).toEqual(['digest']);
    expect(w.calls[0]).toEqual(['job_run_start', { p_job: 'digest', p_run: 41, p_source: 'timer' }]);
    expect(w.finished()[0]).toMatchObject({ p_run: 41, p_status: 'ok' });
  });
});

describe('renewal wording', () => {
  it('says today, tomorrow or the number of days', () => {
    const end = '2026-03-12T05:00:00Z';
    expect([0, 1, 5].map((d) => renewalCopy(7, end, d).title)).toEqual([
      'Your Pro plan ends today',
      'Your Pro plan ends tomorrow',
      'Your Pro plan ends in 5 days',
    ]);
    expect(renewalCopy(0, end, 0).title).toBe('Your Pro plan has ended');
  });
});
