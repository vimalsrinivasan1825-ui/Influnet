import { flag } from '@/lib/feature-flags';
import { adminJson, adminNoRoute, callerClient, jsonError, withSuperAdmin } from '@/lib/api';
import { appEnv } from '@/lib/env';
import { isDistributedRateLimit } from '@/lib/rate-limit';
import { isObservabilityEnabled } from '@/lib/observability';

/**
 * Deep system health, for an admin rather than for a load balancer.
 *
 * `/api/health` answers "is the process up" for the uptime monitor and must
 * stay fast and anonymous. This answers the developer's question — which
 * integrations are actually configured, which migrations this database has,
 * and what this deployment is pointed at — and is admin-only because that
 * information describes the infrastructure.
 *
 * It reports **configuration** and cheap reachability. It deliberately does not
 * call out to Razorpay or Apify on every load: those are paid, rate-limited
 * APIs, and turning a status page into a billing line item is a bad trade.
 */

/**
 * Migrations whose absence changes behaviour, newest first.
 *
 * Every RPC listed here must stay callable with ZERO arguments — see the probe
 * loop below for why. That rules out most of the write RPCs (record_stage_signoff,
 * propose_project, reveal_business_contact, accept_campaign_application and
 * friends all take required arguments), so where a migration ships both a table
 * and a function, the table is the probe. A few migrations are deliberately not
 * probed at all because they create nothing selectable: 148 only adds an
 * existing table to a publication, and 144/147 alter columns on tables that
 * already existed, so a probe would report "applied" either way. A probe that
 * cannot fail is worse than no probe. 149 only seeds nothing and changes a
 * constraint, and 151 redefines functions that already existed, for the same
 * reason.
 *
 * `column` probes are `table.column`, selected through the service-role client
 * — a missing column fails the select, which is exactly the signal.
 */
const FEATURE_PROBES: { migration: string; label: string; probe: string; kind: 'rpc' | 'table' | 'column' }[] = [
  { migration: '257', label: 'Service summary', probe: 'service_plans', kind: 'table' },
  { migration: '251', label: 'Scheduled job records', probe: 'job_health', kind: 'rpc' },
  { migration: '198', label: 'Admin user journey', probe: 'admin_get_user_journey', kind: 'rpc' },
  { migration: '165', label: 'Single-source request notifications', probe: 'collab_notifications_single_source', kind: 'rpc' },
  { migration: '164', label: 'Business approval guards (DB level)', probe: 'business_approval_guards_installed', kind: 'rpc' },
  { migration: '163', label: 'Report context (campaign / request)', probe: 'user_reports.context', kind: 'column' },
  { migration: '162', label: 'Signup consent (Terms + 18+)', probe: 'record_signup_consent', kind: 'rpc' },
  { migration: '161', label: 'Projects survive account deletion (F2)', probe: 'project_deletion_survival_ok', kind: 'rpc' },
  { migration: '150', label: 'Super-admin tier', probe: 'profiles.is_super_admin', kind: 'column' },
  { migration: '146', label: 'Test-run sessions', probe: 'report_test_sessions', kind: 'table' },
  { migration: '142', label: 'Re-engagement nudges', probe: 'nudge_candidates', kind: 'rpc' },
  { migration: '138', label: 'Free-tier ceilings', probe: 'get_entitlements', kind: 'rpc' },
  { migration: '137', label: 'Runtime feature flags', probe: 'feature_flags', kind: 'table' },
  { migration: '135', label: 'Tax invoice numbering', probe: 'invoice_number_counters', kind: 'table' },
  { migration: '126', label: 'Campaign applications', probe: 'campaign_applications', kind: 'table' },
  { migration: '125', label: 'Campaigns', probe: 'campaigns', kind: 'table' },
  { migration: '124', label: 'Project documents', probe: 'project_documents', kind: 'table' },
  { migration: '123', label: 'Saved items', probe: 'saved_items', kind: 'table' },
  { migration: '118', label: 'Report remarks', probe: 'report_remarks', kind: 'table' },
  { migration: '116', label: 'Profile link clicks', probe: 'get_profile_link_reach', kind: 'rpc' },
  { migration: '115', label: 'Billing foundation', probe: 'billing_settings', kind: 'table' },
  { migration: '113', label: 'Collaboration & view stats', probe: 'get_profile_view_stats', kind: 'rpc' },
  { migration: '109', label: 'Rate-limit visibility', probe: 'rate_limit_stats', kind: 'table' },
  { migration: '108', label: 'Admin user activity', probe: 'admin_get_user_activity', kind: 'rpc' },
  { migration: '099', label: 'Live activity feed', probe: 'get_platform_activity', kind: 'rpc' },
  { migration: '098', label: 'Support & feedback', probe: 'support_tickets', kind: 'table' },
  { migration: '098', label: 'Admin analytics', probe: 'get_admin_funnel', kind: 'rpc' },
  { migration: '073', label: 'User activity timeline', probe: 'get_user_activity', kind: 'rpc' },
  { migration: '070', label: 'Admin audit log', probe: 'admin_audit_log', kind: 'table' },
  { migration: '058', label: 'Ownership verification', probe: 'social_account_claims', kind: 'table' },
];

export async function GET(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;
    const scoped = callerClient(req);

    // ── Integrations: configured or not ──────────────────────────────────
    // Presence of a credential, not a live call. "Configured" is the question
    // that actually explains a broken feature nine times out of ten.
    const integrations = [
      { name: 'Supabase', configured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL), required: true },
      { name: 'Service role key', configured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY), required: true },
      { name: 'Stream Chat', configured: Boolean(process.env.STREAM_API_SECRET), required: true },
      { name: 'Razorpay', configured: Boolean(process.env.RAZORPAY_KEY_SECRET), required: true },
      { name: 'Razorpay webhook', configured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET), required: true },
      { name: 'Cloudinary', configured: Boolean(process.env.CLOUDINARY_API_SECRET), required: true },
      { name: 'Instagram (Apify)', configured: Boolean(process.env.APIFY_TOKEN), required: false },
      { name: 'Instagram backup key (Apify)', configured: Boolean(process.env.APIFY_TOKEN_BACKUP), required: false },
      { name: 'Email (Resend)', configured: Boolean(process.env.RESEND_API_KEY), required: false },
      { name: 'Email sending ON', configured: process.env.NOTIFY_EMAILS_ENABLED === 'true', required: false },
      { name: 'Sentry', configured: isObservabilityEnabled(), required: false },
      { name: 'PostHog analytics', configured: Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY), required: false },
      // Read-side keys for /dashboard/admin/observability. The send keys above
      // cannot read anything back.
      {
        name: 'Sentry read API (dashboard)',
        configured: Boolean(process.env.SENTRY_API_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT),
        required: false,
      },
      {
        name: 'PostHog read API (dashboard)',
        configured: Boolean(process.env.POSTHOG_PERSONAL_API_KEY && process.env.POSTHOG_PROJECT_ID),
        required: false,
      },
      { name: 'Distributed rate limiting', configured: isDistributedRateLimit(), required: false },
      // The RUNTIME flag (feature_flags row, env only as its fallback), i.e. what the
      // signup gate is actually doing. This used to read NEXT_PUBLIC_PHONE_OTP_ENABLED,
      // a build-time constant, so it kept saying "off" after the gate was flipped on.
      { name: 'Phone OTP gate (runtime flag)', configured: flag('phone_otp'), required: false },
    ];

    // ── Database reachability + latency ──────────────────────────────────
    const started = Date.now();
    const { error: pingError } = await supabase.from('profiles').select('id').limit(1);
    const dbLatencyMs = Date.now() - started;

    // ── Which migrations this database actually has ──────────────────────
    // The recurring question on this project is "is migration N applied?".
    // Probing the object each one creates answers it from the live database
    // instead of from someone's memory.
    const features = await Promise.all(
      FEATURE_PROBES.map(async (f) => {
        try {
          if (f.kind === 'table') {
            const { error } = await supabase.from(f.probe).select('*').limit(0);
            return { ...f, applied: !error };
          }
          if (f.kind === 'column') {
            const [table, column] = f.probe.split('.');
            const { error } = await supabase.from(table).select(column).limit(0);
            return { ...f, applied: !error };
          }
          // An RPC that exists but rejects us (e.g. 'forbidden') still proves
          // it is installed. PGRST202 is PostgREST's "no function with this
          // name/signature in the schema cache" — the actual "missing" signal.
          // (A plain message-substring check on "does not exist" looked
          // right but never matched PostgREST's real wording — "Could not
          // find the function ... in the schema cache" — so every RPC probe
          // silently reported applied:true no matter what. Every probed RPC
          // here must stay callable with zero args for this check to work.)
          const { error } = await scoped.rpc(f.probe, {});
          return { ...f, applied: error?.code !== 'PGRST202' };
        } catch {
          return { ...f, applied: false };
        }
      }),
    );

    return adminJson(req, {
      environment: {
        app_env: appEnv,
        node_env: process.env.NODE_ENV,
        app_url: process.env.NEXT_PUBLIC_APP_URL ?? null,
        // Which Supabase project this deployment talks to — the fastest way to
        // catch "staging is pointed at the wrong database".
        supabase_project:
          process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/^https?:\/\//, '').split('.')[0] ?? null,
      },
      database: {
        reachable: !pingError,
        latency_ms: dbLatencyMs,
      },
      integrations,
      features,
      checked_at: new Date().toISOString(),
    });
  } catch (error) {
    return jsonError(500, 'Could not read system health', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as POST, adminNoRoute as PUT, adminNoRoute as PATCH, adminNoRoute as DELETE };
