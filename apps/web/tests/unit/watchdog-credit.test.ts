import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCredit, daysLeft } from '@/lib/watchdog/apify-credit';

const DAY = 86_400_000;
const now = Date.parse('2026-12-20T00:00:00Z');
const cycleStart = now - 10 * DAY;
const cycle = { cycleStart, cycleEnd: now + 20 * DAY };

describe('days of Apify credit left', () => {
  it('uses the last day, not the month so far', () => {
    // $2 in ten days, but $1.75 of it since yesterday: under two days left.
    expect(daysLeft(now, { used: 2, limit: 5, ...cycle }, [{ at: now - DAY, used: 0.25 }])).toBeCloseTo(3 / 1.75);
  });
  it('falls back to the month so far without a day of readings', () => {
    expect(daysLeft(now, { used: 2.5, limit: 5, ...cycle }, [])).toBeCloseTo(10);
  });
  it('is not worried when the credit renews first', () => {
    expect(daysLeft(now, { used: 1, limit: 5, ...cycle }, [])).toBe(Infinity);
  });
  it('is zero once spent, and never runs out when nothing is spent', () => {
    expect(daysLeft(now, { used: 5, limit: 5, ...cycle }, [])).toBe(0);
    expect(daysLeft(now, { used: 0, limit: 5, ...cycle }, [])).toBe(Infinity);
  });
  it('ignores readings from before the monthly reset', () => {
    const l = { used: 0.5, limit: 5, cycleStart: now - DAY / 4, cycleEnd: now + 30 * DAY };
    expect(daysLeft(now, l, [{ at: now - DAY, used: 0.1 }])).toBeCloseTo(9);
  });
});

describe('reading the credit', () => {
  const body = {
    data: {
      monthlyUsageCycle: { startAt: '2026-12-10T00:00:00Z', endAt: '2027-01-09T00:00:00Z' },
      limits: { maxMonthlyUsageUsd: 5 },
      current: { monthlyUsageUsd: 2.5 },
    },
  };
  const answer = (status: number, json: unknown = {}) => ({ ok: status < 400, status, json: async () => json });
  beforeEach(() => {
    vi.stubEnv('APIFY_TOKEN', 'main-secret');
    vi.stubEnv('APIFY_TOKEN_BACKUP', 'backup-secret');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('treats a refused key as no credit and still reads the other', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer(401)).mockResolvedValueOnce(answer(200, body)));
    const { credit, history } = await checkCredit({}, now);
    expect(credit).toEqual([{ key: 'main', daysLeft: 0 }, { key: 'backup', daysLeft: 10 }]);
    expect(history).toEqual({ backup: [{ at: now, used: 2.5 }] });
  });

  it('throws when Apify is unreachable or answers in a new shape, without naming a key', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(500)));
    await expect(checkCredit({}, now)).rejects.toThrow(/^Apify limits answered 500$/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(200, { data: {} })));
    await expect(checkCredit({}, now)).rejects.toThrow(/shape we do not know/);
  });

  it('forgets readings older than about a day', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(200, body)));
    const { history } = await checkCredit({ main: [{ at: now - 2 * DAY, used: 1 }, { at: now - DAY, used: 2 }] }, now);
    expect(history.main).toEqual([{ at: now - DAY, used: 2 }, { at: now, used: 2.5 }]);
  });
});
