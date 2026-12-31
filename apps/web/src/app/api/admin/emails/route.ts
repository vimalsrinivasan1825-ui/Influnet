import { z } from 'zod';
import { adminJson, adminNoRoute, jsonError, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getTemplate, listTemplates } from '@/lib/email/templates';
import { emailsEnabled, emailConfigured, fromAddress, isValidEmail } from '@/lib/email/client';
import { emailSettings, renderAndSend } from '@/lib/email/policy';
import { serviceRoleClient } from '@/lib/supabase/service';
import { unsubscribeUrl } from '@/lib/email/unsubscribe';
import { supportEmail } from '@/lib/email/theme';

/**
 * Admin email console.
 *
 * GET ?view=stats&days=30 — what was sent, held back and bounced.
 * GET ?view=search&q=…   — one person's mail.
 * GET  — every template plus the current delivery configuration and the last
 *        few sends, so "why did nothing arrive?" is answerable from one screen.
 * POST — `settings` saves the sending limits; `preview` renders a template to HTML (nothing leaves the server);
 *        `send` mails it to any address you type.
 *
 * The test send goes through renderAndSend(), NOT deliverEmail(): the point of
 * a test is to see the mail, so it deliberately skips opt-outs, the daily cap
 * and the dedupe ledger. It still respects NOTIFY_EMAILS_ENABLED and
 * EMAIL_ALLOWLIST, because those are environment safety rails rather than
 * recipient preferences.
 */

const whole = (max: number) => z.number().int().min(0).max(max);
const SettingsSchema = z.object({
  fallbackDelayMinutes: whole(2880),
  userDailyCap: whole(100),
  userMonthlyCap: whole(3000),
  globalDailyCap: whole(1_000_000),
});

export async function GET(req: Request) {
  const auth = await withSuperAdmin(req);
  if (!auth.ok) return auth.res;

  const { supabase } = auth;
  const params = new URL(req.url).searchParams;
  const view = params.get('view');
  if (view === 'stats' || view === 'search') {
    const admin = serviceRoleClient() as any;
    if (!admin) return jsonError(500, 'Server misconfigured');
    const days = Math.min(Math.max(parseInt(params.get('days') || '30', 10) || 30, 1), 365);
    const { data, error } =
      view === 'stats'
        ? await admin.rpc('admin_email_stats', { p_days: days })
        : await admin.rpc('admin_email_search', { p_query: (params.get('q') || '').slice(0, 120) });
    if (error) {
      // Migration 242 not applied: say so on the page instead of showing zeros.
      if (error.code === 'PGRST202') return jsonError(409, 'Email reporting needs migration 242 on this database.');
      return jsonError(500, 'Could not read email reporting', error);
    }
    if (view === 'search') return adminJson(req, data);
    return adminJson(req, {
      ...data,
      settings: await emailSettings(admin),
      webhookConfigured: !!process.env.RESEND_WEBHOOK_SECRET,
      enabled: emailsEnabled(),
    });
  }

  const { data: recent } = await supabase
    .from('email_deliveries')
    .select('id, to_email, template, category, status, resend_id, error, created_at')
    .order('created_at', { ascending: false })
    .limit(20);

  return adminJson(req, {
    templates: listTemplates(),
    config: {
      enabled: emailsEnabled(),
      apiKeyPresent: emailConfigured(),
      from: fromAddress(),
      replyTo: supportEmail(),
      appUrl: process.env.NEXT_PUBLIC_APP_URL || null,
      allowlist: process.env.EMAIL_ALLOWLIST || null,
      requireVerified: (process.env.EMAIL_REQUIRE_VERIFIED || 'true').trim() !== 'false',
      dailyCap: (await emailSettings((serviceRoleClient() as any) ?? supabase)).userDailyCap,
      // Surfaced because this console exists to answer "why did nothing
      // arrive?" — a silenced template with no visible cause is the worst
      // possible version of that question.
      disabledTemplates: process.env.EMAIL_DISABLED_TEMPLATES || null,
      webhookConfigured: !!process.env.RESEND_WEBHOOK_SECRET,
      environment: process.env.APP_ENV || process.env.NODE_ENV || 'local',
    },
    // Null rather than [] tells the UI to say "migration 100 not applied yet"
    // instead of pretending nothing has ever been sent.
    recent: recent ?? null,
  });
}

export async function POST(req: Request) {
  const auth = await withSuperAdmin(req);
  if (!auth.ok) return auth.res;

  let payload: {
    action?: string;
    templateId?: string;
    data?: Record<string, unknown>;
    to?: string;
    settings?: unknown;
  };
  try {
    payload = await req.json();
  } catch {
    return jsonError(400, 'Invalid JSON body');
  }

  if (payload.action === 'settings') {
    const parsed = SettingsSchema.safeParse(payload.settings);
    if (!parsed.success) return jsonError(400, 'Enter whole numbers within the limits shown.');
    const admin = serviceRoleClient() as any;
    if (!admin) return jsonError(500, 'Server misconfigured');
    const s = parsed.data;
    const { error } = await admin.from('email_settings').upsert({
      id: true,
      fallback_delay_minutes: s.fallbackDelayMinutes,
      user_daily_cap: s.userDailyCap,
      user_monthly_cap: s.userMonthlyCap,
      global_daily_cap: s.globalDailyCap,
      updated_at: new Date().toISOString(),
      updated_by: auth.user.id,
    });
    if (error) return jsonError(500, 'Could not save the limits', error);
    await auditAdmin({
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      action: 'email_settings_changed',
      targetId: null,
      targetType: 'email_settings',
      metadata: s,
      req,
    });
    return adminJson(req, { ok: true, settings: s });
  }

  const tpl = getTemplate(payload.templateId || '');
  if (!tpl) return jsonError(400, `Unknown template: ${payload.templateId}`);

  // Sample data fills every field the caller left out, so a half-filled form
  // still renders instead of printing "undefined" into the email.
  const data = { ...(tpl.sample as Record<string, unknown>), ...(payload.data || {}) };

  if (payload.action === 'preview') {
    return adminJson(req, {
      subject: tpl.subject(data),
      html: tpl.render(data, {
        unsubscribeUrl: tpl.tier === 'account' ? undefined : `${process.env.NEXT_PUBLIC_APP_URL || ''}/api/email/unsubscribe?t=preview`,
      }),
      tier: tpl.tier,
      category: tpl.category,
    });
  }

  if (payload.action === 'send') {
    const to = (payload.to || '').trim();
    if (!isValidEmail(to)) return jsonError(400, 'Enter a valid email address to send to.');

    // Keyed on the admin, not the IP: this endpoint can spend real Resend quota
    // and burn domain reputation, so a shared office IP shouldn't pool the budget.
    const limited = await enforceRateLimit(req, {
      bucket: 'admin-email-test',
      limit: 20,
      windowMs: 60 * 60 * 1000,
      key: auth.user.id,
    });
    if (limited) return limited;

    if (!emailsEnabled()) {
      return jsonError(
        409,
        'Email sending is switched off. Set NOTIFY_EMAILS_ENABLED=true in this environment and restart, then try again.',
      );
    }

    const result = await renderAndSend(tpl, data, to, {
      // A real unsubscribe link for the signed-in admin, so the footer and the
      // Gmail one-click button can be tested for real rather than faked.
      unsubscribeUrl: tpl.tier === 'account' ? undefined : unsubscribeUrl(auth.user.id, tpl.category),
      // Console-only: a half-filled form should still render something.
      fillFromSample: true,
    });

    if (!result.sent) {
      const explain: Record<string, string> = {
        disabled: 'NOTIFY_EMAILS_ENABLED is not "true" in this environment.',
        template_disabled: `“${tpl.label}” is switched off via EMAIL_DISABLED_TEMPLATES in this environment.`,
        no_key: 'RESEND_API_KEY is not set in this environment.',
        not_allowlisted: `${to} is blocked by EMAIL_ALLOWLIST in this environment.`,
        invalid_address: 'That address is not valid.',
        error: result.error || 'Resend rejected the send.',
      };
      return jsonError(502, explain[result.reason] || 'Send failed.');
    }

    await auditAdmin({
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      action: 'email_test_sent',
      targetId: result.id ?? null,
      targetType: 'email_delivery',
      metadata: { templateId: payload.templateId, to },
      req,
    });

    return adminJson(req, { ok: true, id: result.id, to, subject: tpl.subject(data) });
  }

  return jsonError(400, 'action must be "preview" or "send"');
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as PUT, adminNoRoute as PATCH, adminNoRoute as DELETE };
