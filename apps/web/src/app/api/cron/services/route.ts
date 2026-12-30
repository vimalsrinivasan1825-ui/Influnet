import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api';
import { cronAuthorized } from '@/lib/cron-auth';
import { engageAuthorized } from '@/lib/first-collab';
import { finishRun, runId, sendMode, startRun, timerBody, type Source } from '@/lib/job-runs';
import { logger } from '@/lib/logger';
import { needsAttention, serviceRows, summaryCard } from '@/lib/service-summary';
import { serviceRoleClient } from '@/lib/supabase/service';
import { postTeamsCard, teamsChannelSet } from '@/lib/teams';

/**
 * POST /api/cron/services → { status, counts }
 *
 * The morning summary of every service the app depends on, posted to the team's
 * Teams channel (migration 257). Off, dry run (read and count, post nothing) or
 * on. It messages no app user, so the people limit and quiet hours do not apply.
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

    const post = sendMode(run.mode) === 'on';
    if (post && !teamsChannelSet('daily')) {
      const error = 'The Teams channel address is not set on this server. Nothing was sent.';
      await finishRun(admin, run, 'blocked', null, error);
      return NextResponse.json({ status: 'blocked', error });
    }
    try {
      const now = new Date();
      const rows = await serviceRows(admin, now);
      const counts = {
        services: rows.length,
        need_attention: rows.filter(needsAttention).length,
        cannot_check_yet: rows.filter((r) => r.state === 'not_set_up').length,
        posted: post ? 1 : 0,
      };
      if (post && !(await postTeamsCard('daily', summaryCard(rows, now)))) {
        const error = 'Teams did not accept the card.';
        await finishRun(admin, run, 'failed', { ...counts, posted: 0 }, error);
        return NextResponse.json({ status: 'failed', error }, { status: 500 });
      }
      await finishRun(admin, run, 'ok', counts);
      return NextResponse.json({ status: 'ok', counts });
    } catch (error) {
      await finishRun(admin, run, 'failed', null, 'The run stopped with an error. See the server logs.');
      logger.error('[cron/services] failed', { err: error });
      return NextResponse.json({ status: 'failed' }, { status: 500 });
    }
  } catch (error) {
    return jsonError(500, 'Service summary failed', error);
  }
}
