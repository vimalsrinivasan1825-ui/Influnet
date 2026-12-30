import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/cron-auth';
import { engageAuthorized } from '@/lib/first-collab';
import { runLinkChecks } from '@/lib/instagram-link-batch';
import { logger } from '@/lib/logger';

/**
 * Collects the last paid batch of Instagram link checks and starts the next one
 * (migration 253). Called by the database's own timer with the token kept in
 * nudge_settings; CRON_SECRET works too.
 *
 * Safe to call as often as you like: what may be spent is decided in SQL, one
 * batch at a time. It never waits for the provider's run to finish.
 */
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    if (!cronAuthorized(req) && !(await engageAuthorized(req))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const result = await runLinkChecks();
    logger.info('[cron/instagram-links] done', { ...result });
    return NextResponse.json(result);
  } catch (error) {
    logger.error('[cron/instagram-links] failed', { err: error });
    return NextResponse.json({ error: 'The run failed' }, { status: 500 });
  }
}
