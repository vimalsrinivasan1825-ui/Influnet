import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { notifyUser } from '@/lib/notify';
import { flag } from '@/lib/feature-flags';
import { logger } from '@/lib/logger';
import { sendBioLineReminders } from '@/lib/bio-line';
import { cronAuthorized } from '@/lib/cron-auth';

/**
 * Re-engagement nudge fan-out. Invoked by a scheduler (a GitHub Actions cron,
 * or Supabase pg_cron with net.http_post) once a day — see
 * docs/operations/REENGAGEMENT_NUDGES.md. NOT reachable by a normal user.
 *
 * Auth: a bearer secret in the `Authorization` header, compared to
 * `CRON_SECRET`. With no secret configured the route refuses — a re-engagement
 * endpoint open to the internet is a spam cannon.
 *
 * Decides nothing itself: nudge_candidates() (migration 142) returns who is
 * dormant and why, this maps each reason to copy and pushes it through
 * notifyUser (in-app card + Expo push, never email — the `nudge` type carries
 * no email option, deliberately).
 */
export const runtime = 'nodejs';

type Copy = { title: string; body: string; link: string };

/**
 * Same reason, different words: a nudge that reads identically every other day
 * is the one people mute. The variant is picked from the day and the user, so a
 * person sees a fresh line each time but a re-run on the same day cannot send
 * two different ones.
 */
function pick<T>(variants: T[], userId: string): T {
  const day = Math.floor(Date.now() / 86_400_000);
  const salt = userId.charCodeAt(0) + userId.charCodeAt(userId.length - 1);
  return variants[(day + salt) % variants.length];
}

const COMEBACK: Omit<Copy, 'link'>[] = [
  { title: "It's been a while", body: 'Your collaborations, messages and payments are all where you left them.' },
  { title: 'Brands are looking for creators like you', body: 'Open Influnet to see what is new today.' },
  { title: 'Your profile is waiting', body: 'A quick look keeps your work in front of brands.' },
  { title: 'Keep your streak of good work going', body: 'Check your requests and projects in one tap.' },
];

const YOUR_TURN: Omit<Copy, 'link'>[] = [
  { title: 'A project is waiting on you', body: 'Pick up where you left off — the next step is yours.' },
  { title: 'Someone is waiting for your reply', body: 'A quick answer keeps the project moving.' },
];

const COPY: Record<string, (d: any, userId: string) => Copy> = {
  unread_messages: (d) => ({
    title: d.unread > 1 ? `You have ${d.unread} unread messages` : 'You have an unread message',
    body: 'A brand or creator is waiting to hear back from you.',
    link: '/dashboard/messages',
  }),
  your_turn: (_d, userId) => ({ ...pick(YOUR_TURN, userId), link: '/dashboard/projects' }),
  new_campaigns: (d) => ({
    title:
      d.newCampaigns > 1
        ? `${d.newCampaigns} new campaigns since you were here`
        : 'A new campaign since you were here',
    body: 'See what brands are looking for right now.',
    link: '/dashboard/campaigns',
  }),
  comeback: (_d, userId) => ({ ...pick(COMEBACK, userId), link: '/dashboard' }),
};

export async function POST(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Reuses the notification-email master flag: staging/prod run it on, and it
  // is the switch that already gates outbound messaging in general.
  if (!flag('notify_emails')) {
    return NextResponse.json({ skipped: 'notifications disabled', sent: 0 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });

  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // The daily engine (migration 224) covers these reasons and more. With it on,
  // this job would be a second reminder on the same day.
  const engine = await admin.from('nudge_settings').select('mode').maybeSingle();
  const covered = !!engine.data && engine.data.mode !== 'off';
  const { data, error } = covered ? { data: [], error: null } : await (admin.rpc as any)('nudge_candidates', {});
  if (error) {
    logger.error('[cron/nudges] candidate query failed', { err: error });
    return NextResponse.json({ error: 'candidate query failed' }, { status: 500 });
  }

  const candidates = (data ?? []) as { user_id: string; reason: string; detail: any }[];
  let sent = 0;
  // Creators whose Instagram bio is missing our line (migration 223), weekly.
  const bioLine = await sendBioLineReminders(admin);

  for (const c of candidates) {
    const build = COPY[c.reason];
    if (!build) continue;
    const { title, body, link } = build(c.detail ?? {}, c.user_id);
    const ok = await notifyUser({ userId: c.user_id, type: 'nudge', title, body, link, inline: true });
    if (ok) sent += 1;
  }

  logger.info('[cron/nudges] fan-out complete', { candidates: candidates.length, sent, bioLine });
  return NextResponse.json({ candidates: candidates.length, sent, bioLine });
}
