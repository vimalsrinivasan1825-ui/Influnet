import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/cron-auth';
import { engage, engageAuthorized } from '@/lib/first-collab';
import { logger } from '@/lib/logger';
import { serviceRoleClient } from '@/lib/supabase/service';
import { recordRun, timerBody } from '@/lib/job-runs';

/**
 * The 10-minute run: offers of the first collab, then today's reminders
 * (migration 224). Called by the database's own timer with the token kept in
 * nudge_settings; CRON_SECRET works too, for running it by hand. Each run is
 * recorded (251).
 *
 * Safe to call as often as you like: who gets what is claimed in SQL, and
 * two reminders a day per person at most is a unique index (292).
 */
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const bySecret = cronAuthorized(req);
    if (!bySecret && !(await engageAuthorized(req))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const admin = serviceRoleClient();
    const { run } = await timerBody(req);
    const result = admin
      ? await recordRun(admin, 'engage', bySecret ? 'secret' : 'timer', run, async () => {
          const value = await engage();
          return { value, status: value.failed ? ('partial' as const) : ('ok' as const), counts: value };
        })
      : await engage();
    logger.info('[cron/engage] done', result);
    return NextResponse.json(result, { status: result.failed ? 500 : 200 });
  } catch (error) {
    logger.error('[cron/engage] failed', { err: error });
    return NextResponse.json({ error: 'The run failed' }, { status: 500 });
  }
}
