import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { finishRun, holdReason, inQuietHours, recordRun, sendMode, startRun } from '@/lib/job-runs';

/** 10:30 in India. */
const day = new Date('2026-03-10T05:00:00Z');
const at = (ist: string) => new Date(`2026-03-10T${ist}:00+05:30`);
const db = (answer: { data?: unknown; error?: { message: string } | null }) => {
  const rpc = vi.fn(async (..._a: unknown[]) => ({ data: null, error: null, ...answer }));
  return { rpc, client: { rpc } as any };
};

afterEach(() => vi.unstubAllEnvs());

describe('quiet hours', () => {
  it.each([
    ['00:00', true],
    ['08:59', true],
    ['09:00', false],
    ['20:59', false],
    ['21:00', true],
  ])('at %s IST quiet is %s', (time, quiet) => expect(inQuietHours(at(time))).toBe(quiet));
});

describe('holding back', () => {
  it('lets a normal number through by day', () => expect(holdReason(25, 25, day)).toBeNull());
  it('sends to nobody when more are due than the limit', () => expect(holdReason(26, 25, day)).toContain('over the limit of 25'));
  it('sends nothing at night', () => expect(holdReason(1, 25, at('22:00'))).toContain('Outside 09:00'));
});

describe('a server that only records', () => {
  it('turns on into a dry run and leaves the rest alone', () => {
    vi.stubEnv('BROADCAST_DRY_RUN', 'true');
    expect([sendMode('on'), sendMode('off'), sendMode('dry_run'), sendMode(null)]).toEqual(['dry_run', 'off', 'dry_run', null]);
  });
});

describe('recording', () => {
  it('tells nothing-to-do apart from could-not-record', async () => {
    expect(await startRun(db({ data: null }).client, 'digest', 'secret')).toBeNull();
    expect(await startRun(db({ error: { message: 'no such function' } }).client, 'digest', 'secret')).toBeUndefined();
    expect(await startRun(db({ data: { id: 4, mode: 'on', max_people: 25 } }).client, 'digest', 'timer', 4)).toEqual({
      id: 4,
      mode: 'on',
      maxPeople: 25,
    });
  });

  it('writes nothing when there is no row, and never throws', async () => {
    const none = db({});
    await finishRun(none.client, undefined, 'ok');
    await finishRun(none.client, { id: null, mode: 'off', maxPeople: 25 }, 'ok');
    expect(none.rpc).not.toHaveBeenCalled();
    const broken = { rpc: vi.fn(async () => Promise.reject(new Error('down'))) } as any;
    await expect(finishRun(broken, { id: 1, mode: 'on', maxPeople: 25 }, 'ok')).resolves.toBeUndefined();
  });

  it('does the work of a watched job even when it cannot record it', async () => {
    const { client } = db({ error: { message: 'no such function' } });
    const work = vi.fn(async () => ({ value: 7, status: 'ok' as const, counts: {} }));
    expect(await recordRun(client, 'broadcasts', 'secret', undefined, work)).toBe(7);
  });

  it('records a watched job that threw, and passes the error on', async () => {
    const { client, rpc } = db({ data: { id: 9, mode: null, max_people: null } });
    await expect(
      recordRun(client, 'engage', 'timer', 9, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(rpc).toHaveBeenLastCalledWith('job_run_finish', expect.objectContaining({ p_run: 9, p_status: 'failed' }));
  });

  it('takes a run number only from the timer', async () => {
    const { client, rpc } = db({ data: { id: 1 } });
    await recordRun(client, 'engage', 'secret', 99, async () => ({ value: 1, status: 'ok', counts: {} }));
    expect(rpc).toHaveBeenCalledWith('job_run_start', { p_job: 'engage', p_run: null, p_source: 'secret' });
  });
});
