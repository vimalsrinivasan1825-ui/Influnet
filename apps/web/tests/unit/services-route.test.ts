import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  run: { current: { id: 7, mode: 'on', maxPeople: 25 } as any },
  finish: vi.fn(),
  post: vi.fn(async () => true),
  set: vi.fn(() => true),
  rows: vi.fn(async () => [{ key: 'a', name: 'A', state: 'working' }, { key: 'b', name: 'B', state: 'not_set_up' }]),
  to: { current: [] as string[] },
  mail: vi.fn(async () => ({ sent: 1, reason: null as string | null })),
  done: { current: { teams: false, emails: 0 } },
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
  summaryRecipients: () => h.to.current,
  emailSummary: h.mail,
  sentToday: async () => h.done.current,
}));
vi.mock('@/lib/teams', () => ({ postTeamsCard: h.post, teamsChannelSet: h.set }));

import { POST } from '@/app/api/cron/services/route';

const call = (auth = 'Bearer secret') => POST(new Request('http://x/api/cron/services', { method: 'POST', headers: { authorization: auth } }));

describe('POST /api/cron/services', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.run.current = { id: 7, mode: 'on', maxPeople: 25 };
    h.to.current = [];
    h.done.current = { teams: false, emails: 0 };
  });
  afterEach(() => vi.unstubAllEnvs());

  it('answers nobody else', async () => {
    expect((await call('Bearer wrong')).status).toBe(404);
    expect(h.rows).not.toHaveBeenCalled();
  });

  it('posts the card and records counts only', async () => {
    expect((await call()).status).toBe(200);
    expect(h.post).toHaveBeenCalledWith('daily', { type: 'AdaptiveCard' });
    expect(h.finish.mock.calls[0].slice(2)).toEqual(['ok', { services: 2, need_attention: 0, cannot_check_yet: 1, teams_posted: 1, emails_sent: 0 }, null]);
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

  it('is blocked, not failed, with neither a channel nor an address', async () => {
    h.set.mockReturnValueOnce(false);
    expect((await call()).status).toBe(200);
    expect(h.finish.mock.calls[0][2]).toBe('blocked');
  });

  it('answers 500 when Teams refuses the card', async () => {
    h.post.mockResolvedValueOnce(false);
    expect((await call()).status).toBe(500);
    expect(h.finish.mock.calls[0][2]).toBe('failed');
  });

  const counts = () => h.finish.mock.calls[0][3];
  const address = 'team@example.test';

  it('sends both, and counts the email about to go', async () => {
    h.to.current = [address];
    expect((await call()).status).toBe(200);
    expect(h.rows.mock.calls[0]).toEqual([{}, expect.any(Date), 1]);
    expect(counts()).toMatchObject({ teams_posted: 1, emails_sent: 1 });
  });

  it('still posts to Teams when the email fails, and says which went', async () => {
    h.to.current = [address];
    h.mail.mockResolvedValueOnce({ sent: 0, reason: 'not_allowlisted' });
    expect((await call()).status).toBe(500);
    expect(h.post).toHaveBeenCalled();
    expect(h.finish.mock.calls[0].slice(2)).toEqual(['partial', expect.objectContaining({ teams_posted: 1, emails_sent: 0 }), 'The email did not go out (not_allowlisted).']);
  });

  it('still emails when Teams refuses the card', async () => {
    h.to.current = [address];
    h.post.mockResolvedValueOnce(false);
    await call();
    expect(h.mail).toHaveBeenCalled();
    expect(h.finish.mock.calls[0][2]).toBe('partial');
    expect(counts()).toMatchObject({ teams_posted: 0, emails_sent: 1 });
  });

  it('sends by email alone when there is no channel', async () => {
    h.to.current = [address];
    h.set.mockReturnValueOnce(false);
    expect((await call()).status).toBe(200);
    expect(h.post).not.toHaveBeenCalled();
    expect(h.finish.mock.calls[0][2]).toBe('ok');
  });

  it('on a retry, sends only what has not gone', async () => {
    h.to.current = [address];
    h.done.current = { teams: true, emails: 0 };
    await call();
    expect(h.post).not.toHaveBeenCalled();
    expect(h.mail).toHaveBeenCalled();
    expect(counts()).toMatchObject({ teams_posted: 1, emails_sent: 1 });
  });
});
