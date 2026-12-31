import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/cron-auth';
import { engageAuthorized } from '@/lib/first-collab';
import { runBroadcastCycle } from '@/lib/broadcasts';
import { flushEmailOutbox } from '@/lib/email/outbox';
import { serviceRoleClient } from '@/lib/supabase/service';
import { jsonError } from '@/lib/api';
import { recordRun, timerBody } from '@/lib/job-runs';

/**
 * POST /api/cron/broadcasts → CycleResult
 *
 * One broadcast cycle: enqueue due one-off / recurring runs, send queued push,
 * in-app and email deliveries, poll push receipts, refresh run stats. Invoked
 * by the database's timer when something is ready (broadcast_tick, migration 243),
 * with .github/workflows/admin-broadcasts.yml as a slower second way in.
 * Safe to overlap — see lib/broadcasts.ts. Each cycle is recorded (251).
 */
export const runtime = 'nodejs';

export async function POST(req: Request) {
  const bySecret = cronAuthorized(req);
  if (!bySecret && !(await engageAuthorized(req))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const admin = serviceRoleClient();
  if (!admin) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
  try {
    const { run } = await timerBody(req);
    const value = await recordRun(admin, 'broadcasts', bySecret ? 'secret' : 'timer', run, async () => {
      const result = await runBroadcastCycle(admin);
      // A second way to send waiting mail, besides the server's own timer.
      const emailOutbox = await flushEmailOutbox(admin);
      const counts = {
        dry_run: result.dryRun,
        due: result.due,
        enqueued: result.enqueued,
        push_sent: result.push.sent,
        push_errors: result.push.errors,
        in_app: result.inApp.delivered,
        email_sent: result.email.sent,
        receipts: result.receipts.checked,
        waiting_mail_sent: emailOutbox.sent,
      };
      return { value: { ...result, emailOutbox }, status: 'ok' as const, counts };
    });
    return NextResponse.json(value);
  } catch (error) {
    return jsonError(500, 'Broadcast cycle failed', error);
  }
}
