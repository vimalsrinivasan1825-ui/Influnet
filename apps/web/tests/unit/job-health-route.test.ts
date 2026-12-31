import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ audit: vi.fn(async () => true), auth: { current: null as any } }));
vi.mock('@/lib/api', () => ({
  withSuperAdmin: async () => h.auth.current,
  adminJson: (_r: Request, body: unknown) => Response.json(body),
  jsonError: (status: number, error: string) => Response.json({ error }, { status }),
}));
vi.mock('@/lib/admin-audit', () => ({ auditAdmin: h.audit }));
vi.mock('@/lib/site', () => ({ originFromHeaders: (x: Headers) => x.get('x-origin') ?? 'https://app.test' }));

import { GET, PATCH, POST } from '@/app/api/admin/health/jobs/route';

function supabase(health: { data?: unknown; error?: { code: string } } = {}) {
  const writes: [string, any][] = [];
  const sb = {
    rpc: async () => ({ data: health.data ?? [], error: health.error ?? null }),
    from: (table: string) => {
      const link: any = {
        select: () => link, eq: () => link, order: () => link, limit: () => link,
        maybeSingle: async () => ({ data: table === 'nudge_settings' ? { base_url: null } : { status: 'ok' }, error: null }),
        update: (v: object) => {
          writes.push([table, v]);
          return { eq: async () => ({ error: null }) };
        },
      };
      return link;
    },
  };
  h.auth.current = { ok: true, supabase: sb, user: { id: 'a1', email: 'owner@example.test' } };
  return writes;
}

const req = (method: string, body?: unknown, origin = 'https://app.test') =>
  new Request('http://x/api/admin/health/jobs', { method, headers: { 'x-origin': origin }, body: body ? JSON.stringify(body) : undefined });

describe('/api/admin/health/jobs', () => {
  beforeEach(() => h.audit.mockClear());

  it('turns away anyone who is not a super admin', async () => {
    h.auth.current = { ok: false, res: Response.json({}, { status: 403 }) };
    for (const res of [await GET(req('GET')), await POST(req('POST', {})), await PATCH(req('PATCH', {}))]) expect(res.status).toBe(403);
  });

  it('shows each job with its last run and the address it would save', async () => {
    supabase({ data: [{ job: 'cleanup', state: 'off' }] });
    expect(await (await GET(req('GET'))).json()).toEqual({
      available: true,
      jobs: [{ job: 'cleanup', state: 'off', last_run: { status: 'ok' } }],
      address: { saved: null, here: 'https://app.test' },
    });
  });

  it('says so, without an error, before the migration', async () => {
    supabase({ error: { code: 'PGRST202' } });
    expect((await (await GET(req('GET'))).json()).available).toBe(false);
  });

  it('saves only the address that was shown, and records who did it', async () => {
    const writes = supabase();
    expect((await POST(req('POST', { address: 'https://somewhere-else.test' }))).status).toBe(409);
    expect((await POST(req('POST', { address: 'http://localhost:3000' }, 'http://localhost:3000'))).status).toBe(400);
    expect(writes).toEqual([]);
    expect((await POST(req('POST', { address: 'https://app.test' }))).status).toBe(200);
    expect(writes).toEqual([['nudge_settings', expect.objectContaining({ base_url: 'https://app.test', updated_by: 'a1' })]]);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'scheduled_job_timer_connected' }));
  });

  it('switches only the daily jobs', async () => {
    const writes = supabase();
    for (const job of ['broadcasts', 'engage', 'email_outbox']) expect((await PATCH(req('PATCH', { job, mode: 'on' }))).status).toBe(400);
    expect((await PATCH(req('PATCH', { job: 'digest', mode: 'sometimes' }))).status).toBe(400);
    expect(writes).toEqual([]);
    expect((await PATCH(req('PATCH', { job: 'digest', mode: 'dry_run' }))).status).toBe(200);
    expect(writes).toEqual([['scheduled_jobs', { mode: 'dry_run' }]]);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'scheduled_job_mode_changed', metadata: { job: 'digest', mode: 'dry_run' } }));
  });
});
