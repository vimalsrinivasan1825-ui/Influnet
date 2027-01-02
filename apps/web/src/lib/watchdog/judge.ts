import type { Alert } from './alert';
import type { Credit } from './apify-credit';

/** Counts from watchdog_signals() (migration 252). */
export interface Signals {
  /** Different numbers the SMS company refused in the last 15 minutes. */
  codes_refused: number;
  /** Latest people in a row who were sent a code and never used it. */
  codes_unused_in_a_row: number;
  /** Latest people in a row who confirmed a phone and have no account. */
  confirmed_no_account_in_a_row: number;
  /** New accounts in the last 6 hours, and the usual number for these hours. */
  signups: number;
  signups_usual: number;
  /** The last 30 minutes of email. */
  emails_failed: number;
  emails_tried: number;
  /** The last 24 hours, and the point where activity mail stops (Admin, Emails). */
  emails_day: number;
  emails_day_cap: number;
}

/** One row of job_health(), the daily-jobs work's own verdict on each job. */
export interface Job {
  job: string;
  name: string;
  state: 'ok' | 'off' | 'waiting' | 'late' | 'failing' | 'blocked';
  reason: string | null;
}

/** database_health() (migration 267). */
export interface Database {
  size_mb: number;
  /** What the plan allows; null when nobody has typed it in. */
  limit_mb: number | null;
  connections: number;
  connections_max: number;
}

/** The database machine's memory (lib/watchdog/memory). */
export interface Memory {
  total_mb: number;
  available_mb: number;
  /** Pushed out to the slow disk because it did not fit. */
  swap_used_mb: number;
}

export interface Settings {
  /**
   * How many people in a row count as a fault. NULL is off: the right number
   * depends on how many people normally finish, which has to be read from real
   * history first (docs/operations/RUNBOOK.md, Alerts).
   */
  stuck_signups_limit: number | null;
  unused_codes_limit: number | null;
}

export const LIMITS = {
  codesRefused: 3,
  signupsUsual: 6,
  emailsFailed: 5,
  loginFailures: 3,
  creditWarningDays: 3,
  creditCriticalDays: 1,
  databaseWarning: 0.8,
  databaseCritical: 0.95,
  connectionsWarning: 0.8,
  memoryWarning: 0.2,
  memoryCritical: 0.1,
};

/** Numbers in, alerts out. Everything that decides whether to wake someone is here. */
export function judge(
  s: Signals,
  settings: Settings,
  loginFailures: number,
  credit: Credit[] | null,
  /** null = the check is not available here, which says nothing about the jobs. */
  jobs: Job[] | null = null,
  /** Reads of Sentry that failed in a row, where bugs are being watched. */
  sentryFailures = 0,
  /** null = the check is not available here, which says nothing about the database. */
  database: Database | null = null,
  /** null = never read here. */
  memory: Memory | null = null,
): Alert[] {
  const alerts: Alert[] = [];

  if (loginFailures >= LIMITS.loginFailures) {
    alerts.push({
      name: 'login_down', severity: 'critical',
      text: 'Nobody can log in: the login service is not answering.',
      counts: { failures: loginFailures },
    });
  }
  if (s.codes_refused >= LIMITS.codesRefused) {
    alerts.push({
      name: 'phone_codes_refused', severity: 'critical',
      text: 'Phone codes are not being sent, so people cannot sign up.',
      counts: { people: s.codes_refused },
    });
  }
  if (settings.unused_codes_limit !== null && s.codes_unused_in_a_row >= settings.unused_codes_limit) {
    alerts.push({
      name: 'phone_codes_not_arriving', severity: 'critical',
      text: 'Phone codes are sent but nobody is using them. They may not be arriving.',
      counts: { people: s.codes_unused_in_a_row },
    });
  }
  if (settings.stuck_signups_limit !== null && s.confirmed_no_account_in_a_row >= settings.stuck_signups_limit) {
    alerts.push({
      name: 'signups_stuck', severity: 'critical',
      text: 'People confirm their phone but no account is created.',
      counts: { people: s.confirmed_no_account_in_a_row },
    });
  }
  if (s.signups === 0 && s.signups_usual >= LIMITS.signupsUsual) {
    alerts.push({
      name: 'signups_stopped', severity: 'warning',
      text: 'No new accounts in 6 hours, at a time of day that usually has some.',
      counts: { usual: s.signups_usual },
    });
  }
  if (s.emails_failed >= LIMITS.emailsFailed && s.emails_failed * 2 > s.emails_tried) {
    alerts.push({
      name: 'email_failing', severity: 'warning',
      text: 'Most emails are failing.',
      counts: { failed: s.emails_failed, tried: s.emails_tried },
    });
  }
  if (s.emails_day_cap > 0 && s.emails_day >= s.emails_day_cap) {
    alerts.push({
      name: 'email_daily_limit', severity: 'warning',
      text: "Today's email limit is reached. Only account emails are going out.",
      counts: { sent: s.emails_day, limit: s.emails_day_cap },
    });
  }

  if (database?.limit_mb) {
    const full = database.size_mb / database.limit_mb;
    const counts = { size_mb: database.size_mb, limit_mb: database.limit_mb };
    if (full >= LIMITS.databaseCritical) {
      alerts.push({
        name: 'database_full', severity: 'critical',
        text: 'The database is almost full. When it is full, nobody can sign up, chat or pay.',
        counts,
      });
    } else if (full >= LIMITS.databaseWarning) {
      alerts.push({
        name: 'database_filling', severity: 'warning',
        text: 'The database is over 80% full. Move to a bigger plan or clear old data.',
        counts,
      });
    }
  }
  if (database && database.connections >= database.connections_max * LIMITS.connectionsWarning) {
    alerts.push({
      name: 'database_busy', severity: 'warning',
      text: 'The database is close to its limit of open connections, so requests may start failing.',
      counts: { connections: database.connections, limit: database.connections_max },
    });
  }

  if (memory) {
    const free = memory.available_mb / memory.total_mb;
    const counts = { free_mb: memory.available_mb, total_mb: memory.total_mb, on_disk_mb: memory.swap_used_mb };
    if (free < LIMITS.memoryCritical) {
      alerts.push({
        name: 'database_memory_out', severity: 'critical',
        text: 'The database has almost no memory left. The app may stop answering.',
        counts,
      });
      // More pushed out to disk than fits in memory: how live froze, with 20% still "free".
    } else if (free < LIMITS.memoryWarning || memory.swap_used_mb > memory.total_mb) {
      alerts.push({
        name: 'database_memory_low', severity: 'warning',
        text: 'The database is short of memory, so the app will get slow.',
        counts,
      });
    }
  }

  // An hour of failed reads: without this the channel is quiet and looks healthy.
  if (sentryFailures >= 6) {
    alerts.push({
      name: 'sentry_watch_failing', severity: 'warning',
      text: 'The app cannot read Sentry, so new bugs are not reaching the Teams channel.',
    });
  }

  // The list is never empty when the jobs are set up, so empty is broken, not fine.
  if (jobs?.length === 0) {
    alerts.push({
      name: 'jobs_unknown', severity: 'warning',
      text: 'The list of scheduled jobs is empty, so none of them is being watched.',
    });
  }
  for (const j of jobs ?? []) {
    if (j.state !== 'late' && j.state !== 'failing' && j.state !== 'blocked') continue;
    // A failure's reason is the error itself, which changes from run to run and
    // would raise a new alert each time. It is on the admin health page.
    const why = j.state === 'failing' || !j.reason ? '' : ` ${j.reason}`;
    alerts.push({ name: `job_${j.job}`, severity: 'warning', text: `Scheduled job "${j.name}" is ${j.state}.${why}` });
  }

  if (credit?.length) {
    const main = credit[0];
    const counts = { days_left: Math.round(main.daysLeft * 10) / 10 };
    if (credit.every((c) => c.daysLeft < LIMITS.creditCriticalDays)) {
      alerts.push({
        name: 'instagram_credit_out', severity: 'critical',
        text: 'Instagram checks stop within a day: every Apify account is out of credit or refused.',
        counts,
      });
    } else if (main.daysLeft < LIMITS.creditWarningDays) {
      alerts.push({
        name: 'instagram_credit_low', severity: 'warning',
        text: 'The main Apify account has under 3 days of credit left, or was refused.',
        counts,
      });
    }
  }
  return alerts;
}
