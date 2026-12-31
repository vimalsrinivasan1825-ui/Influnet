/**
 * The arithmetic of the daily service summary. Nothing here reads anything: a
 * number that was not read stays absent, it is never filled in.
 */

export const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 60 * 60 * 1000;

/** A billing period. `end` is the first moment after it. */
export interface Period {
  start: Date;
  end: Date;
}

export type Cycle = 'monthly' | 'yearly';

/** 'fine', recharge 'soon' or 'now', or 'none': there is nothing to recharge. */
export type Advice = 'fine' | 'soon' | 'now' | 'none';

export const daysInPeriod = (p: Period) => Math.round((p.end.getTime() - p.start.getTime()) / DAY_MS);

/** At least one day, so the first hours of a period do not multiply into a fortune. */
export function daysPassed(p: Period, now: Date): number {
  return Math.min(Math.max((now.getTime() - p.start.getTime()) / DAY_MS, 1), daysInPeriod(p));
}

export const daysUntilEnd = (p: Period, now: Date) => Math.max((p.end.getTime() - now.getTime()) / DAY_MS, 0);

/** Spent ÷ days passed × days in the period. */
export const expectedByEnd = (spent: number, p: Period, now: Date) => (spent / daysPassed(p, now)) * daysInPeriod(p);

/** How many days what is left lasts at this speed; null when nothing is being used. */
export function lastsDays(left: number, spent: number, p: Period, now: Date): number | null {
  return spent > 0 ? Math.max(left, 0) / (spent / daysPassed(p, now)) : null;
}

/**
 * `resetsIn` is the days until the allowance fills up again, or null for a
 * prepaid balance that only a recharge fills.
 */
export function advise(a: { left: number; limit?: number | null; lasts: number | null; resetsIn: number | null }): Advice {
  if (a.left <= 0) return 'now';
  if (a.lasts !== null) {
    if (a.resetsIn === null) {
      if (a.lasts <= 3) return 'now';
      if (a.lasts <= 14) return 'soon';
    } else if (a.lasts < a.resetsIn) {
      return a.lasts <= 3 ? 'now' : 'soon';
    }
  }
  return a.limit && a.left / a.limit < 0.1 ? 'soon' : 'fine';
}

export const worst = (...all: Advice[]): Advice =>
  all.includes('now') ? 'now' : all.includes('soon') ? 'soon' : all.includes('fine') ? 'fine' : 'none';

/** `months` after a date, staying on its day of the month where the month has one. */
export function addMonths(anchor: Date, months: number): Date {
  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(anchor.getUTCDate(), last)));
}

export const calendarMonth = (now: Date): Period => ({
  start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
  end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
});

/** The period that holds `now`, counted from any one renewal date (YYYY-MM-DD). */
export function billingPeriod(renewal: string, cycle: Cycle, now: Date): Period {
  const anchor = new Date(`${renewal}T00:00:00Z`);
  const step = cycle === 'yearly' ? 12 : 1;
  const apart = (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (now.getUTCMonth() - anchor.getUTCMonth());
  let k = Math.floor(apart / step);
  while (addMonths(anchor, k * step) > now) k -= 1;
  while (addMonths(anchor, (k + 1) * step) <= now) k += 1;
  return { start: addMonths(anchor, k * step), end: addMonths(anchor, (k + 1) * step) };
}

/** Today in India, as the UTC midnight of that date. */
export function todayIst(now: Date): Date {
  const d = new Date(now.getTime() + IST_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** The next renewal from today in India (today counts). */
export function nextRenewal(renewal: string, cycle: Cycle, now: Date): Date {
  const today = todayIst(now);
  const p = billingPeriod(renewal, cycle, today);
  return p.start.getTime() === today.getTime() ? p.start : p.end;
}

export const shortDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export type Currency = 'USD' | 'INR';

export function money(amount: number, currency: Currency): string {
  const digits = currency === 'INR' || amount >= 100 ? 0 : 2;
  const n = amount.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${currency === 'INR' ? 'Rs ' : '$'}${n}`;
}
