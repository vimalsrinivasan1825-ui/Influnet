import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { allows } from '@/lib/admin-access';
import { cached } from '@/lib/admin-cache';

/**
 * GET /api/admin/todo → { items: [{ key, label, hint, href, count, oldestAt }] }
 *
 * Everything waiting on a person on our side. Open to every console member,
 * but a queue is listed only to someone who holds its section.
 */
const BASE = '/dashboard/admin';

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, access } = auth;

    // count: 'exact' counts in SQL; one row comes back, the oldest.
    const oldest = (table: string, column: string, extra = '') =>
      (supabase as any).from(table).select(`${column}${extra}`, { count: 'exact' }).order(column, { ascending: true }).limit(1);
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const real = ', profiles!inner(is_test_user)';

    const queues = [
      { key: 'business_checks', module: 'approvals', label: 'Businesses to check', hint: 'They sent their details. We promised an answer within 2 business days.', href: `${BASE}/approvals`, column: 'sent_at',
        query: () => oldest('business_checks', 'sent_at', real).eq('status', 'sent').eq('profiles.is_test_user', false) },
      { key: 'businesses', module: 'approvals', label: 'Businesses not approved yet', hint: 'They cannot publish a campaign until then. Ask them for what is missing.', href: `${BASE}/approvals?tab=unsent`, column: 'created_at',
        query: () => oldest('business_profiles', 'created_at', real).eq('approval_status', 'pending_review').eq('profiles.is_test_user', false) },
      { key: 'creators', module: 'approvals', label: 'Creators waiting for verification', hint: 'They asked for the verified badge.', href: `${BASE}/approvals?tab=creators`, column: 'updated_at',
        query: () => oldest('profiles', 'updated_at').eq('role', 'influencer').eq('is_test_user', false).in('verification_status', ['pending', 'in_review', 'needs_more_info']) },
      { key: 'campaigns', module: 'campaigns', label: 'Campaigns to review', hint: 'Not visible to creators yet.', href: `${BASE}/campaigns`, column: 'created_at',
        query: () => oldest('campaigns', 'created_at').eq('status', 'pending_review') },
      { key: 'pro', module: 'subscribers', label: 'Pro payment requests', hint: 'Someone wants to pay and is waiting for us.', href: `${BASE}/subscribers`, column: 'created_at',
        query: () => oldest('subscription_requests', 'created_at').in('status', ['pending', 'contacted']) },
      { key: 'support', module: 'support', label: 'Support tickets open', hint: 'Waiting for a reply or a fix.', href: `${BASE}/support`, column: 'created_at',
        query: () => oldest('support_tickets', 'created_at').in('status', ['open', 'pending']) },
      { key: 'reports', module: 'moderation', label: 'User reports to check', hint: 'Someone reported another account.', href: `${BASE}/reports`, column: 'created_at',
        query: () => oldest('user_reports', 'created_at').in('status', ['open', 'reviewing']) },
      { key: 'feedback', module: 'feedback', label: 'Feedback not read', hint: 'Sent from inside the app.', href: `${BASE}/feedback`, column: 'created_at',
        query: () => oldest('product_feedback', 'created_at').eq('status', 'new') },
      { key: 'calls', module: 'calls', label: 'Follow-up calls due', hint: 'Due today or already late.', href: `${BASE}/calls`, column: 'follow_up_on',
        query: () => oldest('admin_calls', 'follow_up_on').lte('follow_up_on', today).eq('follow_up_done', false) },
      { key: 'collab_help', module: 'first_collab', label: 'Creators who asked our team to contact them', hint: 'About their collab with Influnet.', href: `${BASE}/first-collab?show=help`, column: 'created_at',
        query: () => oldest('first_collab_help', 'created_at').eq('status', 'open') },
    ];

    // The same for everyone, so it is shared between them.
    const all = await cached('todo', () =>
      Promise.all(
        queues.map(async (q) => {
          const { data, count, error } = await q.query();
          // One broken queue must not hide the rest, and must not read as zero.
          return { key: q.key, count: error ? null : (count ?? 0), oldestAt: (data?.[0]?.[q.column] as string) ?? null };
        }),
      ),
    );

    const items = queues
      .filter((q) => allows(access, q.module, 'view'))
      .map((q) => {
        const found = all.find((a) => a.key === q.key)!;
        return { key: q.key, label: q.label, hint: q.hint, href: q.href, count: found.count, oldestAt: found.oldestAt };
      });

    // Theirs alone, so never from the shared copy.
    if (allows(access, 'first_collab', 'view')) {
      const { data, count, error } = await oldest('first_collab_followups', 'assigned_at').eq('assigned_to', auth.user.id).is('done_at', null);
      if (error || count) {
        items.unshift({ key: 'collab_mine', label: 'Creators given to you', hint: 'Call or write to them about their collab.', href: `${BASE}/first-collab?show=mine`,
          count: error ? null : (count ?? 0), oldestAt: (data?.[0]?.assigned_at as string) ?? null });
      }
    }

    return adminJson(req, { items });
  } catch (error) {
    return jsonError(500, 'Could not load what is waiting', error);
  }
}
