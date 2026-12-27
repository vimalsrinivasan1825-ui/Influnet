import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/cron-auth';
import { engage, engageAuthorized } from '@/lib/first-collab';
import { logger } from '@/lib/logger';

/**
 * The 10-minute run: offers of the first collab, then today's reminders
 * (migration 224). Called by the database's own timer with the token kept in
 * nudge_settings; CRON_SECRET works too, for running it by hand.
 *
 * Safe to call as often as you like: who gets what is claimed in SQL, and one
 * reminder a day per person is a unique index.
 */
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    if (!cronAuthorized(req) && !(await engageAuthorized(req))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const result = await engage();
    logger.info('[cron/engage] done', result);
    return NextResponse.json(result, { status: result.failed ? 500 : 200 });
  } catch (error) {
    logger.error('[cron/engage] failed', { err: error });
    return NextResponse.json({ error: 'The run failed' }, { status: 500 });
  }
}
