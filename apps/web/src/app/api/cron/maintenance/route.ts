import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cronAuthorized } from '@/lib/cron-auth';
import { engageAuthorized } from '@/lib/first-collab';
import { serviceRoleClient } from '@/lib/supabase/service';
import { notifyUser } from '@/lib/notify';
import { logger } from '@/lib/logger';
import { jsonError } from '@/lib/api';
import { renewalCopy } from '@/lib/renewal-reminders';
import { getTemplate } from '@/lib/email/templates';
import { recordSent, renderAndSend } from '@/lib/email/policy';
import { sendVerifyLaterReminders } from '@/lib/instagram-verify-later';
import { loadObservability } from '@/lib/observability-dashboard';
import {
  finishRun, holdReason, runId, sendMode, startRun, timerBody,
  type Run, type RunStatus, type Source,
} from '@/lib/job-runs';

/**
 * POST /api/cron/maintenance → { reminders?, digest? }
 *
 * The daily messages (migration 251), each with its own switch: off, dry run
 * (count only) or on.
 *   • reminders: Pro renewal, and creators who signed up while Instagram checks
 *     were down (238);
 *   • digest: yesterday's numbers, emailed to every super admin.
 * The database's timer calls this at 10:30 IST and names the jobs still to do;
 * CRON_SECRET with no body does both. Clean-up is not here: it is plain SQL on
 * the same timer (run_cleanup).
 *
 * A job that fails makes the answer 500. One that is held back (a setting is off,
 * too many people, night time) is recorded as blocked and answers 200.
 */
export const runtime = 'nodejs';
export const maxDuration = 300;

const JOBS = ['reminders', 'digest'] as const;
type Job = (typeof JOBS)[number];
interface Outcome {
  status: RunStatus;
  counts: Record<string, unknown>;
  error?: string;
}

export async function POST(req: Request) {
  const bySecret = cronAuthorized(req);
  if (!bySecret && !(await engageAuthorized(req))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const source: Source = bySecret ? 'secret' : 'timer';
  const admin = serviceRoleClient();
  if (!admin) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

  try {
    const { runs } = await timerBody(req);
    const result: Record<string, unknown> = {};
    let failed = false;
    for (const job of JOBS) {
      if (runs && !(job in runs)) continue;
      const out = await runJob(admin, job, source, source === 'timer' ? runId(runs?.[job]) : null);
      result[job] = out;
      if (out.status === 'failed' || out.status === 'partial') failed = true;
    }
    logger.info('[cron/maintenance] complete', result);
    return NextResponse.json(result, { status: failed ? 500 : 200 });
  } catch (error) {
    return jsonError(500, 'Maintenance run failed', error);
  }
}

async function runJob(admin: SupabaseClient, job: Job, source: Source, requested: number | null) {
  const run = await startRun(admin, job, source, requested);
  if (run === undefined) return { status: 'failed' as const, counts: {}, error: 'The run could not be recorded, so nothing was sent.' };
  if (run === null) return { status: 'skipped' as const };
  if (run.mode === 'off') return { status: 'off' as const };
  let out: Outcome;
  try {
    const mode = sendMode(run.mode);
    out = job === 'reminders' ? await sendReminders(admin, run, mode !== 'on') : await sendAdminDigest(admin, run, mode !== 'on');
  } catch (error) {
    logger.error(`[cron/maintenance] ${job} failed`, { err: error });
    out = { status: 'failed', counts: {}, error: 'The run stopped with an error. See the server logs.' };
  }
  await finishRun(admin, run, out.status, out.counts, out.error ?? null);
  return out;
}

type Renewal = { user_id: string; stage: number; period_end: string; days_left: number };

async function sendReminders(admin: SupabaseClient, run: Run, dryRun: boolean): Promise<Outcome> {
  const [renewals, waiting] = await Promise.all([
    (admin.rpc as any)('renewal_reminders_due'),
    (admin.rpc as any)('instagram_verify_later_due'),
  ]);
  const unread = renewals.error ?? waiting.error;
  if (unread) {
    logger.error('[cron/maintenance] could not see who is due', { error: unread.message });
    return { status: 'failed', counts: {}, error: 'Could not work out who is due.' };
  }
  const renewalDue = ((renewals.data ?? []) as Renewal[]).length;
  const verifyDue = Number(waiting.data ?? 0);
  const counts: Record<string, unknown> = { renewal_due: renewalDue, verify_later_due: verifyDue, renewal_sent: 0, verify_later_sent: 0 };
  if (dryRun) return { status: 'ok', counts };
  if (!renewalDue && !verifyDue) return { status: 'ok', counts };
  const held = holdReason(renewalDue + verifyDue, run.maxPeople);
  if (held) return { status: 'blocked', counts, error: held };

  const errors: string[] = [];
  const claimed = await (admin.rpc as any)('claim_renewal_reminders', { p_limit: run.maxPeople });
  if (claimed.error) {
    logger.error('[cron/maintenance] could not claim renewal reminders', { error: claimed.error.message });
    errors.push('Renewal reminders could not be claimed.');
  }
  const people = (claimed.data ?? []) as Renewal[];
  let sent = 0;
  for (const c of people) {
    const { title, body } = renewalCopy(c.stage, c.period_end, c.days_left);
    const ok = await notifyUser({
      inline: true,
      userId: c.user_id,
      type: 'reminder',
      title,
      body,
      link: '/dashboard/billing',
      email: {
        templateId: 'generic',
        category: 'payment',
        dedupeKey: `renewal:${c.user_id}:${c.stage}:${c.period_end.slice(0, 10)}`,
        data: { title, body, link: '/dashboard/billing', ctaLabel: 'Renew Pro' },
      },
    });
    if (ok) sent += 1;
  }
  counts.renewal_sent = sent;
  if (sent < people.length) errors.push('Some renewal reminders were not saved.');

  const later = await sendVerifyLaterReminders(admin, Math.max(run.maxPeople - people.length, 0));
  counts.verify_later_sent = later.sent;
  if (later.skipped === 'error') errors.push('Verify-later reminders failed.');
  else if (later.skipped) counts.verify_later_skipped = later.skipped;

  return errors.length
    ? { status: 'partial', counts, error: errors.join(' ') }
    : { status: 'ok', counts };
}

/**
 * G17: "is anyone about to be surprised by something that happened overnight".
 * Yesterday, midnight to midnight in India, so nothing falls between two emails.
 * Reuses admin_period_kpis (158): it carries no admin_has_permission check of
 * its own (only REVOKEd from PUBLIC/anon/authenticated, which a service-role
 * call isn't subject to).
 */
async function sendAdminDigest(admin: SupabaseClient, run: Run, dryRun: boolean): Promise<Outcome> {
  const tpl = getTemplate('admin_digest');
  if (!tpl) return { status: 'failed', counts: {}, error: 'The digest template is missing.' };

  const founders = await admin.from('profiles').select('id').eq('role', 'admin').eq('is_super_admin', true);
  if (founders.error) return { status: 'failed', counts: {}, error: 'Could not read who receives it.' };
  const ids = ((founders.data ?? []) as { id: string }[]).map((f) => f.id);
  const counts = { recipients: ids.length, sent: 0 };
  if (!ids.length) return { status: 'blocked', counts, error: 'No super admin to send it to.' };
  if (dryRun) return { status: 'ok', counts };
  const held = holdReason(ids.length, run.maxPeople);
  if (held) return { status: 'blocked', counts, error: held };

  const now = new Date();
  const todayIst = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const end = new Date(`${todayIst}T00:00:00+05:30`);
  const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
  const day = new Date(start.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [kpis, approvals, verifications, tickets, observability] = await Promise.all([
    (admin.rpc as any)('admin_period_kpis', { v_from: start.toISOString(), v_to: end.toISOString() }),
    admin.from('business_profiles').select('user_id', { count: 'exact', head: true }).eq('approval_status', 'pending_review'),
    admin.from('profiles').select('id', { count: 'exact', head: true }).eq('verification_status', 'in_review'),
    admin
      .from('support_tickets')
      .select('id', { count: 'exact', head: true })
      .not('status', 'in', '(resolved,closed)')
      .eq('awaiting_admin', true)
      .lt('last_message_at', new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()),
    loadObservability({}),
  ]);
  // A digest of zeros reads as a quiet day, so send none rather than a wrong one.
  const bad = [kpis, approvals, verifications, tickets].find((r) => r.error);
  if (bad) {
    logger.error('[cron/maintenance] digest numbers failed', { err: bad.error });
    return { status: 'failed', counts, error: 'Could not read the numbers.' };
  }
  const k = kpis.data ?? {};
  const data = {
    dateLabel: start.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }),
    newSignups: k.signups ?? 0,
    newCreators: k.signups_creators ?? 0,
    newBusinesses: k.signups_businesses ?? 0,
    gmvRupees: `₹${Math.round((k.gmv_paise ?? 0) / 100).toLocaleString('en-IN')}`,
    openTicketsOver24h: tickets.count ?? 0,
    pendingApprovals: approvals.count ?? 0,
    pendingVerifications: verifications.count ?? 0,
    sentryNewIssues: observability.sentry.totals.newIn24h,
    sentryConfigured: observability.sentry.configured,
    dashboardUrl: '/dashboard/admin/founder',
  };

  let switchedOff = false;
  for (const id of ids) {
    const { data: authUser, error: authErr } = await admin.auth.admin.getUserById(id);
    const to = authUser?.user?.email;
    if (authErr || !to) continue;
    const result = await renderAndSend(tpl, data, to, { idempotencyKey: `admin-digest:${day}:${id}` });
    if (result.sent) {
      counts.sent += 1;
      await recordSent({ userId: id, to, template: tpl.id, category: tpl.category, resendId: result.id });
    } else {
      if (result.reason === 'disabled') switchedOff = true;
      logger.warn('[cron/maintenance] digest send failed', { founderId: id, reason: result.reason });
    }
  }
  if (counts.sent === ids.length) return { status: 'ok', counts };
  if (switchedOff && !counts.sent) return { status: 'blocked', counts, error: 'Email sending is switched off on this server.' };
  return { status: counts.sent ? 'partial' : 'failed', counts, error: 'Not every super admin could be emailed.' };
}
