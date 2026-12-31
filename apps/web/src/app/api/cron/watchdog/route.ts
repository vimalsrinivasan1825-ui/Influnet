import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/cron-auth';
import { serviceRoleClient } from '@/lib/supabase/service';
import { logger } from '@/lib/logger';
import { raiseAlert } from '@/lib/watchdog/alert';
import { runWatchdog } from '@/lib/watchdog/run';

/**
 * The every-minute check, run by hand. `?drill=1` skips the checks and writes a
 * test alert, to prove a real one would reach people.
 *
 * The app runs this itself each minute (lib/watchdog/ticker.ts); nothing needs
 * to call it on a schedule.
 */
export const runtime = 'nodejs';

export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  if (new URL(req.url).searchParams.get('drill') === '1') {
    raiseAlert({ name: 'drill', severity: 'critical', text: 'This is a drill. Nothing is wrong.' });
    return NextResponse.json({ drill: true });
  }

  const admin = serviceRoleClient();
  if (!admin) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  try {
    return NextResponse.json(await runWatchdog(admin));
  } catch (err) {
    logger.error('[watchdog] failed', { err });
    return NextResponse.json({ error: 'The check failed' }, { status: 500 });
  }
}
