import { z } from 'zod';
import { adminJson, adminNoRoute, jsonError, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { originFromHeaders } from '@/lib/site';

/**
 * The scheduled jobs, for the health page (migration 251). Super admin only.
 *
 *   GET    how each job is doing, its last run, and the address the database
 *          timer calls.
 *   POST   { address } — save this server's address for the timer. The address
 *          must be the one shown, so nobody saves one they have not seen.
 *   PATCH  { job, mode } — switch a daily job off, to dry run, or on.
 */

interface Health {
  job: string;
  name: string;
  state: string;
  last_ok_at: string | null;
  reason: string;
  mode: string | null;
}

export async function GET(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const sb = auth.supabase;
    const here = originFromHeaders(req.headers);

    const health = await sb.rpc('job_health');
    // Before migration 251 there is nothing to show, which is not an error.
    if (health.error?.code === 'PGRST202') return adminJson(req, { available: false, jobs: [], address: { saved: null, here } });
    if (health.error) return jsonError(500, 'Could not read the scheduled jobs', health.error);

    const [settings, ...runs] = await Promise.all([
      sb.from('nudge_settings').select('base_url').maybeSingle(),
      ...((health.data ?? []) as Health[]).map((j) =>
        sb.from('job_runs').select('status, mode, created_at, counts, error').eq('job', j.job)
          .order('created_at', { ascending: false }).limit(1).maybeSingle()),
    ]);
    if (settings.error) return jsonError(500, 'Could not read the timer address', settings.error);

    return adminJson(req, {
      available: true,
      jobs: ((health.data ?? []) as Health[]).map((j, i) => ({ ...j, last_run: runs[i]?.data ?? null })),
      address: { saved: settings.data?.base_url ?? null, here },
    });
  } catch (error) {
    return jsonError(500, 'Could not read the scheduled jobs', error);
  }
}

const Connect = z.object({ address: z.string().url() });
const Switch = z.object({
  job: z.enum(['cleanup', 'digest', 'reminders', 'services']),
  mode: z.enum(['off', 'dry_run', 'on']),
});

export async function POST(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Connect.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'An address is required');
    const here = originFromHeaders(req.headers);
    if (parsed.data.address !== here) return jsonError(409, `This server's address is ${here}. Reload the page and check it.`);
    if (!here.startsWith('https://')) return jsonError(400, 'The database can only call an https address.');

    const { error } = await auth.supabase.from('nudge_settings')
      .update({ base_url: here, updated_by: auth.user.id, updated_at: new Date().toISOString() })
      .eq('id', true);
    if (error) return jsonError(500, 'Could not save the address', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'scheduled_job_timer_connected', targetType: 'scheduled_jobs', metadata: { address: here }, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save the address', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Switch.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'A job and a mode are required');
    const { job, mode } = parsed.data;
    const { error } = await auth.supabase.from('scheduled_jobs').update({ mode }).eq('job', job);
    if (error) return jsonError(500, 'Could not switch the job', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'scheduled_job_mode_changed', targetType: 'scheduled_jobs', metadata: { job, mode }, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not switch the job', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as PUT, adminNoRoute as DELETE };
