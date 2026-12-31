import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api';
import { cronAuthorized } from '@/lib/cron-auth';
import { engageAuthorized } from '@/lib/first-collab';
import { finishRun, runId, sendMode, startRun, timerBody, type Source } from '@/lib/job-runs';
import { logger } from '@/lib/logger';
import { emailSummary, needsAttention, sentToday, serviceRows, summaryCard, summaryRecipients } from '@/lib/service-summary';
import { serviceRoleClient } from '@/lib/supabase/service';
import { postTeamsCard, teamsChannelSet } from '@/lib/teams';

/**
 * POST /api/cron/services → { status, counts }
 *
 * The morning summary of every service the app depends on (migration 257), to
 * the team's Teams channel and to the addresses in SERVICE_SUMMARY_EMAILS. Off,
 * dry run (read and count, send nothing) or on. It messages no app user, so the
 * people limit and quiet hours do not apply.
 *
 * The two ways out fail separately: one failing does not stop the other, the run
 * says which went, and a retry sends only what has not gone.
 */
export const runtime = 'nodejs';
export const maxDuration = 120;

export async function POST(req: Request) {
  const bySecret = cronAuthorized(req);
  if (!bySecret && !(await engageAuthorized(req))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const source: Source = bySecret ? 'secret' : 'timer';
  const admin = serviceRoleClient();
  if (!admin) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

  try {
    const body = await timerBody(req);
    const run = await startRun(admin, 'services', source, source === 'timer' ? runId(body.run) : null);
    if (run === undefined) return NextResponse.json({ status: 'failed', error: 'The run could not be recorded.' }, { status: 500 });
    if (run === null) return NextResponse.json({ status: 'skipped' });
    if (run.mode === 'off') return NextResponse.json({ status: 'off' });

    const send = sendMode(run.mode) === 'on';
    const teams = teamsChannelSet('daily');
    const to = summaryRecipients();
    if (send && !teams && !to.length) {
      const error = 'Neither the Teams channel nor an email address is set on this server. Nothing was sent.';
      await finishRun(admin, run, 'blocked', null, error);
      return NextResponse.json({ status: 'blocked', error });
    }
    try {
      const now = new Date();
      const done = send ? await sentToday(admin, now) : { teams: false, emails: 0 };
      const mailDone = to.length > 0 && done.emails >= to.length;
      const rows = await serviceRows(admin, now, send && !mailDone ? to.length : 0);

      // null: that way out is not set up, or this is a dry run.
      let posted: boolean | null = null;
      let mail: { sent: number; reason: string | null } | null = null;
      if (send) {
        if (done.teams) posted = true;
        else if (teams) posted = await postTeamsCard('daily', summaryCard(rows, now));
        if (mailDone) mail = { sent: done.emails, reason: null };
        else if (to.length) mail = await emailSummary(rows, now, to);
      }
      const mailed = mail === null ? null : mail.sent >= to.length;
      const problems = [
        posted === false ? 'Teams did not accept the card.' : null,
        mailed === false ? `The email did not go out (${mail?.reason ?? 'error'}).` : null,
      ].filter(Boolean).join(' ');
      const status = !problems ? 'ok' : posted || mail?.sent ? 'partial' : 'failed';
      const counts = {
        services: rows.length,
        need_attention: rows.filter(needsAttention).length,
        cannot_check_yet: rows.filter((r) => r.state === 'not_set_up').length,
        teams_posted: posted ? 1 : 0,
        emails_sent: mail?.sent ?? 0,
      };
      await finishRun(admin, run, status, counts, problems || null);
      return NextResponse.json({ status, counts, ...(problems ? { error: problems } : {}) }, { status: problems ? 500 : 200 });
    } catch (error) {
      await finishRun(admin, run, 'failed', null, 'The run stopped with an error. See the server logs.');
      logger.error('[cron/services] failed', { err: error });
      return NextResponse.json({ status: 'failed' }, { status: 500 });
    }
  } catch (error) {
    return jsonError(500, 'Service summary failed', error);
  }
}
