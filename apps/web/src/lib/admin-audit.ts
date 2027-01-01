import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Append-only audit trail for admin actions.
 *
 * The admin login is shared with the client, so "who did this, and when" has to
 * be answerable after the fact. Writes go through the service-role key because
 * `admin_audit_log` has no INSERT policy for `authenticated` — the trail must
 * not be forgeable from a browser session.
 *
 * Like notifyUser(), this NEVER throws: a failed audit write must not roll back
 * the admin action it describes. Failures are logged loudly instead.
 */
export type AdminAction =
  | 'verification_decided'
  | 'business_approval_changed'
  // What a business sent to be checked (migration 301)
  | 'business_proof_opened'
  | 'business_fix_asked'
  | 'business_proof_asked'
  | 'collab_deleted'
  | 'collab_status_changed'
  | 'account_suspended'
  | 'account_suspension_lifted'
  | 'verified_removed'
  | 'verified_restored'
  | 'user_signed_out'
  | 'password_reset_sent'
  | 'project_cancelled'
  | 'project_reopened'
  | 'project_deleted'
  | 'report_resolved'
  | 'campaign_moderated'
  | 'feedback_triaged'
  | 'early_access_deleted'
  | 'event_registration_updated'
  | 'event_registration_deleted'
  | 'event_survey_form_updated'
  | 'saved_report_created'
  | 'saved_report_deleted'
  | 'email_test_sent'
  | 'email_settings_changed'
  | 'issue_created'
  | 'issue_updated'
  | 'issue_deleted'
  | 'support_replied'
  | 'support_note_added'
  | 'support_ticket_updated'
  | 'user_viewed'
  | 'admin_provisioned'
  | 'admin_revoked'
  | 'user_deleted'
  | 'user_updated'
  // Admin CRM (migrations 152–160)
  | 'report_exported'
  | 'broadcast_created'
  | 'broadcast_updated'
  | 'broadcast_scheduled'
  | 'broadcast_sent'
  | 'broadcast_test_sent'
  | 'broadcast_paused'
  | 'broadcast_cancelled'
  | 'broadcast_approved'
  | 'broadcast_deleted'
  | 'lead_created'
  | 'lead_updated'
  | 'lead_note_added'
  | 'user_nudged'
  // Login limits, calls, ad spend, manual payments (migrations 210, 211)
  | 'access_settings_updated'
  | 'access_granted'
  | 'access_revoked'
  | 'access_session_ended'
  | 'call_logged'
  | 'call_updated'
  | 'call_deleted'
  | 'ad_spend_added'
  | 'ad_spend_updated'
  | 'ad_spend_deleted'
  | 'manual_payment_recorded'
  | 'manual_payment_voided'
  // Collecting for Pro requests (migration 236)
  | 'pro_payment_details_updated'
  // The special price for Pro (migration 280)
  | 'pro_offer_updated'
  | 'pro_payment_card_sent'
  | 'pro_receipt_sent_back'
  // Level Up (migration 216)
  | 'level_up_enabled'
  | 'level_up_disabled'
  | 'star_removed'
  | 'star_restored'
  // Page designs (migration 255)
  | 'page_designs_switched'
  // First collab and daily nudges (migration 224)
  | 'app_card_saved'
  | 'app_card_deleted'
  | 'app_card_settings_updated'
  | 'instagram_link_settings_updated'
  | 'instagram_link_creator'
  | 'page_design_priced'
  | 'first_collab_settings_updated'
  | 'first_collab_screens_published'
  | 'first_collab_started'
  | 'first_collab_reset'
  | 'first_collab_reviewed'
  | 'first_collab_help_done'
  | 'first_collab_reward_done'
  | 'first_collab_assigned'
  | 'first_collab_contacted'
  | 'first_collab_emailed'
  | 'first_collab_messaged'
  | 'first_collab_language_set'
  | 'nudge_sent_now'
  // The reminder system (migration 285)
  | 'reminder_settings_updated'
  | 'reminder_message_updated'
  | 'reminder_test_sent'
  // Claude through /api/mcp (migration 265)
  | 'mcp_switched'
  | 'mcp_connected'
  | 'mcp_connection_ended'
  | 'mcp_tool_used'
  | 'mcp_action_approved'
  | 'mcp_action_declined'
  // The owner's control room (migration 266)
  | 'admin_sessions_ended'
  | 'developer_mac_registered'
  | 'developer_opened'
  // Scheduled jobs on the health page (migration 251)
  | 'scheduled_job_timer_connected'
  | 'scheduled_job_mode_changed'
  | 'service_plan_changed'
  // scripts/reset-admin-mfa.mjs writes this one directly (no admin session).
  | 'admin_mfa_reset';

export interface AuditInput {
  actorId: string;
  actorEmail?: string | null;
  action: AdminAction;
  targetId?: string | null;
  targetType?: string | null;
  metadata?: Record<string, unknown>;
  req?: Request;
}

function serviceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Best-effort client IP: the LAST x-forwarded-for entry, which our own edge
// appended. Everything before it is whatever the caller sent, so the first entry
// let an admin write any address into the log. Advisory only, never authorization.
function clientIp(req?: Request): string | null {
  if (!req) return null;
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',').at(-1)!.trim() || null;
  return req.headers.get('x-real-ip');
}

export async function auditAdmin(input: AuditInput): Promise<boolean> {
  try {
    const sb = serviceClient();
    if (!sb) {
      console.error('[audit] SUPABASE_SERVICE_ROLE_KEY missing — admin action NOT audited:', input.action);
      return false;
    }
    const { error } = await sb.from('admin_audit_log').insert({
      actor_id: input.actorId,
      actor_email: input.actorEmail ?? null,
      action: input.action,
      target_id: input.targetId ?? null,
      target_type: input.targetType ?? null,
      metadata: input.metadata ?? {},
      ip_address: clientIp(input.req),
    });
    if (error) {
      console.error('[audit] failed to write admin audit row:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('[audit] exception while auditing:', err);
    return false;
  }
}
