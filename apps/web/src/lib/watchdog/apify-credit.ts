/**
 * How many days of Instagram checks the Apify credit still pays for.
 *
 * A percentage would warn too late: 70% of a $5 allowance is under a day at the
 * rate that ran out on 28 December 2026. So this asks how fast it is going.
 *
 * SERVER-ONLY. The keys never reach a log line or an error message.
 */
const LIMITS_URL = 'https://api.apify.com/v2/users/me/limits';
const DAY = 86_400_000;

export type KeyName = 'main' | 'backup';

export interface Reading {
  at: number;
  used: number;
}
/** About a day of hourly readings per key, kept in watchdog_state. */
export type CreditHistory = Partial<Record<KeyName, Reading[]>>;

export interface Credit {
  key: KeyName;
  /** Days left at the current rate. Infinity when it renews before it runs out. */
  daysLeft: number;
}

interface Limits {
  used: number;
  limit: number;
  cycleStart: number;
  cycleEnd: number;
}

/** Days left, from this reading and the ones before it. */
export function daysLeft(now: number, l: Limits, earlier: Reading[]): number {
  const left = l.limit - l.used;
  if (left <= 0) return 0;

  // Readings above the current figure belong to the month before it reset.
  const oldest = earlier.find((r) => r.used <= l.used && r.at >= l.cycleStart);
  const perDay =
    oldest && now - oldest.at >= 0.8 * DAY
      ? ((l.used - oldest.used) / (now - oldest.at)) * DAY
      : l.used / Math.max(1, (now - l.cycleStart) / DAY);

  if (perDay <= 0) return Infinity;
  const days = left / perDay;
  return now + days * DAY >= l.cycleEnd ? Infinity : days;
}

async function readLimits(token: string): Promise<Limits | 'refused'> {
  const res = await fetch(LIMITS_URL, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 401 || res.status === 403) return 'refused';
  if (!res.ok) throw new Error(`Apify limits answered ${res.status}`);
  const { data } = await res.json();
  const limits: Limits = {
    used: Number(data?.current?.monthlyUsageUsd),
    limit: Number(data?.limits?.maxMonthlyUsageUsd),
    cycleStart: Date.parse(data?.monthlyUsageCycle?.startAt),
    cycleEnd: Date.parse(data?.monthlyUsageCycle?.endAt),
  };
  if (Object.values(limits).some((n) => !Number.isFinite(n))) {
    throw new Error('Apify limits came back in a shape we do not know');
  }
  return limits;
}

/** Reads every configured key. Throws if any cannot be read, so a gap is never "fine". */
export async function checkCredit(
  history: CreditHistory,
  now = Date.now(),
): Promise<{ credit: Credit[]; history: CreditHistory }> {
  const main = process.env.APIFY_TOKEN?.trim();
  const backup = process.env.APIFY_TOKEN_BACKUP?.trim();
  const keys: [KeyName, string][] = [];
  if (main) keys.push(['main', main]);
  if (backup && backup !== main) keys.push(['backup', backup]);

  const credit: Credit[] = [];
  const next: CreditHistory = {};
  for (const [key, token] of keys) {
    const l = await readLimits(token);
    if (l === 'refused') {
      credit.push({ key, daysLeft: 0 });
      continue;
    }
    const earlier = (history[key] ?? []).filter((r) => now - r.at <= 1.05 * DAY);
    credit.push({ key, daysLeft: daysLeft(now, l, earlier) });
    next[key] = [...earlier, { at: now, used: l.used }];
  }
  return { credit, history: next };
}
