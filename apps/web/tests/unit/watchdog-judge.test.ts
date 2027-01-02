import { describe, it, expect } from 'vitest';
import { judge, type Settings, type Signals } from '@/lib/watchdog/judge';

const quiet: Signals = {
  codes_refused: 0, codes_unused_in_a_row: 0, confirmed_no_account_in_a_row: 0,
  signups: 0, signups_usual: 0,
  emails_failed: 0, emails_tried: 0, emails_day: 0, emails_day_cap: 80,
};
const off: Settings = { stuck_signups_limit: null, unused_codes_limit: null };
const names = (s: Partial<Signals> = {}, settings = off, login = 0, credit: Parameters<typeof judge>[3] = null) =>
  judge({ ...quiet, ...s }, settings, login, credit).map((a) => `${a.severity}:${a.name}`);

describe('watchdog judge', () => {
  it('says nothing on an empty night', () => {
    expect(names()).toEqual([]);
  });

  it('warns at 80% of the database and rings at 95%, only where the limit is known', () => {
    const db = (size_mb: number, limit_mb: number | null = 500, connections = 5) =>
      judge(quiet, off, 0, null, null, 0, { size_mb, limit_mb, connections, connections_max: 60 }).map((a) => `${a.severity}:${a.name}`);
    expect(db(399)).toEqual([]);
    expect(db(400)).toEqual(['warning:database_filling']);
    expect(db(475)).toEqual(['critical:database_full']);
    expect(db(9000, null)).toEqual([]);
    expect(db(10, 500, 47)).toEqual([]);
    expect(db(10, 500, 48)).toEqual(['warning:database_busy']);
  });

  it('warns when memory is short, as it was the day live froze', () => {
    const mem = (available_mb: number, swap_used_mb = 0, total_mb = 2000) =>
      judge(quiet, off, 0, null, null, 0, null, { total_mb, available_mb, swap_used_mb }).map((a) => `${a.severity}:${a.name}`);
    expect(mem(1400)).toEqual([]);
    expect(mem(400)).toEqual([]);
    expect(mem(399)).toEqual(['warning:database_memory_low']);
    expect(mem(199)).toEqual(['critical:database_memory_out']);
    // 2 January 2027, on the smallest size.
    expect(mem(90, 700, 434)).toEqual(['warning:database_memory_low']);
    // Dev on an ordinary day.
    expect(mem(150, 352, 408)).toEqual([]);
  });

  it('needs three different people refused a code', () => {
    expect(names({ codes_refused: 2 })).toEqual([]);
    expect(names({ codes_refused: 3 })).toEqual(['critical:phone_codes_refused']);
  });

  it('needs three failed login checks in a row', () => {
    expect(names({}, off, 2)).toEqual([]);
    expect(names({}, off, 3)).toEqual(['critical:login_down']);
  });

  it('keeps the two "in a row" checks off until a limit is set', () => {
    const many = { confirmed_no_account_in_a_row: 50, codes_unused_in_a_row: 50 };
    expect(names(many)).toEqual([]);
    const on = { stuck_signups_limit: 6, unused_codes_limit: 6 };
    expect(names({ confirmed_no_account_in_a_row: 5, codes_unused_in_a_row: 5 }, on)).toEqual([]);
    expect(names({ confirmed_no_account_in_a_row: 6 }, on)).toEqual(['critical:signups_stuck']);
    expect(names({ codes_unused_in_a_row: 6 }, on)).toEqual(['critical:phone_codes_not_arriving']);
  });

  it('only misses signups where some are usual', () => {
    expect(names({ signups_usual: 5 })).toEqual([]);
    expect(names({ signups_usual: 6 })).toEqual(['warning:signups_stopped']);
    expect(names({ signups_usual: 6, signups: 1 })).toEqual([]);
  });

  it('needs both a number and a share of failed emails', () => {
    expect(names({ emails_failed: 4, emails_tried: 4 })).toEqual([]);
    expect(names({ emails_failed: 5, emails_tried: 10 })).toEqual([]);
    expect(names({ emails_failed: 5, emails_tried: 9 })).toEqual(['warning:email_failing']);
  });

  it('warns when the daily email limit is reached, and not when it is set to none', () => {
    expect(names({ emails_day: 79 })).toEqual([]);
    expect(names({ emails_day: 80 })).toEqual(['warning:email_daily_limit']);
    expect(names({ emails_day_cap: 0 })).toEqual([]);
  });

  it('warns on the main Apify account, and is critical only when both are nearly out', () => {
    const c = (main: number, backup: number) =>
      names({}, off, 0, [{ key: 'main', daysLeft: main }, { key: 'backup', daysLeft: backup }]);
    expect(c(3, 0)).toEqual([]);
    expect(c(2.9, 30)).toEqual(['warning:instagram_credit_low']);
    expect(c(0, 1)).toEqual(['warning:instagram_credit_low']);
    expect(c(0.9, 0.9)).toEqual(['critical:instagram_credit_out']);
  });

  it('raises 28 December as one problem', () => {
    // Both accounts empty, everyone stopping after their phone was confirmed.
    expect(
      names({ confirmed_no_account_in_a_row: 4 }, { ...off, stuck_signups_limit: 6 }, 0, [{ key: 'main', daysLeft: 0 }]),
    ).toEqual(['critical:instagram_credit_out']);
  });
});
