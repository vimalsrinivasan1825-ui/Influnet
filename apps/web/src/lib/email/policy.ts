import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { sendEmail, emailsEnabled, isValidEmail } from './client';
import { getTemplate, type EmailCategory, type TemplateDef, type TemplateId } from './templates';
import { unsubscribeUrl } from './unsubscribe';

/**
 * Every "should we actually send this?" decision lives here — one place, so the
 * answer can't drift between the 21 notifyUser() call sites, the payment
 * webhook and any future cron.
 *
 * Order matters. Suppression is checked first and has no override: mailing an
 * address that already hard-bounced or filed a spam complaint is the single
 * fastest way to get a sending domain blacklisted, and no product requirement
 * outranks that.
 */

export type SkipReason =
  | 'disabled'
  | 'template_disabled'
  | 'no_recipient'
  | 'unverified'
  | 'suppressed'
  | 'opted_out'
  | 'daily_cap'
  | 'monthly_cap'
  | 'global_cap'
  | 'duplicate'
  | 'unknown_template'
  | 'send_failed';

export type DeliveryResult =
  | { sent: true; id: string | null }
  | { sent: false; reason: SkipReason; detail?: string };

export interface EmailSettings {
  fallbackDelayMinutes: number;
  userDailyCap: number;
  userMonthlyCap: number;
  globalDailyCap: number;
}

/** Used only when migration 242 is not applied or the row cannot be read. */
export const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  fallbackDelayMinutes: 10,
  userDailyCap: Number(process.env.EMAIL_DAILY_CAP || 3),
  userMonthlyCap: 30,
  globalDailyCap: 80,
};

/** The limits, as set in Admin → Emails. */
export async function emailSettings(sb: SupabaseClient): Promise<EmailSettings> {
  const { data, error } = await sb
    .from('email_settings')
    .select('fallback_delay_minutes, user_daily_cap, user_monthly_cap, global_daily_cap')
    .maybeSingle();
  if (error || !data) {
    if (error && !isMissingTable(error)) console.error('[email] settings read failed:', error.message);
    return DEFAULT_EMAIL_SETTINGS;
  }
  const row = data as Record<string, number>;
  return {
    fallbackDelayMinutes: row.fallback_delay_minutes,
    userDailyCap: row.user_daily_cap,
    userMonthlyCap: row.user_monthly_cap,
    globalDailyCap: row.global_daily_cap,
  };
}

/** Every status that means the mail left us. The webhook moves `sent` onwards. */
const WENT_OUT = ['sent', 'delivered', 'bounced', 'complained'];

/**
 * Per-template kill switch, e.g. `EMAIL_DISABLED_TEMPLATES=payment_failed,unread_messages`.
 *
 * The switches above it are all-or-nothing (`NOTIFY_EMAILS_ENABLED`) or
 * per-person (`email_preferences`). Neither helps with the case this exists for:
 * one template misbehaving — bad copy, a broken link, a loop mailing the same
 * people — where you want that ONE mail silenced in seconds without a deploy and
 * without taking password resets down with it.
 *
 * Read per call rather than cached at module load so changing the variable takes
 * effect on the next send, not the next cold start.
 *
 * Deliberately applies to account-tier mail too. Every other gate exempts
 * tier A, but this one is the operator's override of last resort — if a
 * verification mail is the thing looping, "you may not turn it off" is the
 * wrong answer.
 */
function templateDisabled(templateId: string): boolean {
  const raw = (process.env.EMAIL_DISABLED_TEMPLATES || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .includes(templateId.toLowerCase());
}

function service(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * True when the error is "this table doesn't exist yet".
 *
 * This project's hosted database routinely runs a few migrations behind the
 * repo, and email must degrade rather than break when 098 hasn't been applied:
 * a missing preferences table should not stop an account-security mail.
 */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return error?.code === '42P01' || /relation .* does not exist/i.test(error?.message || '');
}

// ── Individual checks ───────────────────────────────────────────────────────

async function isSuppressed(sb: SupabaseClient, email: string): Promise<boolean> {
  const { data, error } = await sb
    .from('email_suppressions')
    .select('email')
    .eq('email', email.toLowerCase())
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) {
      console.warn('[email] email_suppressions missing — migration 100 not applied; skipping suppression check');
      return false;
    }
    // Fail OPEN on a transient read error: a database blip should not silence
    // a password reset. The bounce webhook will re-suppress on the next event.
    console.error('[email] suppression check failed:', error.message);
    return false;
  }
  return !!data;
}

async function optedOut(sb: SupabaseClient, userId: string, category: EmailCategory): Promise<boolean> {
  if (category === 'account') return false; // tier A is never optional
  const { data, error } = await sb
    .from('email_preferences')
    .select('collab, project, payment, message, marketing')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return false;
    console.error('[email] preference check failed:', error.message);
    return false;
  }
  // No row = defaults. Marketing defaults OFF, everything else ON.
  if (!data) return category === 'marketing';
  const prefs = data as Record<string, boolean>;
  return prefs[category] === false;
}

/**
 * The first limit this mail would break, if any. Account mail (sign-in,
 * security, codes, welcome) and payment mail are never held back.
 */
async function overCap(
  sb: SupabaseClient,
  userId: string,
  category: EmailCategory,
): Promise<'daily_cap' | 'monthly_cap' | 'global_cap' | null> {
  if (category === 'account' || category === 'payment') return null;
  const limits = await emailSettings(sb);
  const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
  const base = (since: string) =>
    sb.from('email_deliveries').select('id', { count: 'exact', head: true }).in('status', WENT_OUT).gte('created_at', since);

  const checks = [
    ['daily_cap', limits.userDailyCap, base(ago(24)).eq('user_id', userId).not('category', 'in', '(account,payment)')],
    ['monthly_cap', limits.userMonthlyCap, base(ago(24 * 30)).eq('user_id', userId).not('category', 'in', '(account,payment)')],
    ['global_cap', limits.globalDailyCap, base(ago(24))],
  ] as const;

  for (const [reason, limit, query] of checks) {
    const { count, error } = await query;
    if (error) {
      if (isMissingTable(error)) return null;
      console.error('[email] cap check failed:', error.message);
      continue;
    }
    if ((count ?? 0) >= limit) return reason;
  }
  return null;
}

/** How many emails that are not account or payment mail can still go out now. null when it cannot be told. */
export async function emailRoom(sb: SupabaseClient): Promise<{ left: number; used: number; limit: number } | null> {
  const [{ globalDailyCap: limit }, { count, error }] = await Promise.all([
    emailSettings(sb),
    sb.from('email_deliveries').select('id', { count: 'exact', head: true }).in('status', WENT_OUT)
      .gte('created_at', new Date(Date.now() - 24 * 3600_000).toISOString()),
  ]);
  if (error) {
    console.error('[email] room check failed:', error.message);
    return null;
  }
  const used = count ?? 0;
  return { left: Math.max(limit - used, 0), used, limit };
}

/**
 * Write one row for a mail that was decided against, so Admin → Emails can show
 * what was held back and why. No dedupe key: a skip must not block a later send.
 */
export async function recordSkip(
  sb: SupabaseClient,
  row: { userId: string; to: string; template: string; category: EmailCategory; reason: string },
): Promise<void> {
  const { error } = await sb.from('email_deliveries').insert({
    user_id: row.userId,
    to_email: row.to,
    template: row.template,
    category: row.category,
    status: 'skipped',
    error: row.reason,
  });
  if (error && !isMissingTable(error)) console.error('[email] skip not recorded:', error.message);
}

/**
 * Claim the right to send by inserting the ledger row FIRST.
 *
 * Doing it before the Resend call is what makes dedupe real: two concurrent
 * webhook redeliveries both try to insert the same dedupe_key, the unique
 * constraint lets exactly one win, and the loser skips instead of sending a
 * second copy.
 *
 * Returns the row id (null if the ledger is unavailable), or 'duplicate'.
 */
async function claim(
  sb: SupabaseClient,
  row: {
    userId: string | null;
    to: string;
    template: string;
    category: EmailCategory;
    dedupeKey?: string;
    subject?: string;
  },
): Promise<string | null | 'duplicate'> {
  const insert = (extra: Record<string, unknown>) =>
    sb
      .from('email_deliveries')
      .insert({
        user_id: row.userId,
        to_email: row.to,
        template: row.template,
        category: row.category,
        dedupe_key: row.dedupeKey ?? null,
        status: 'pending',
        ...extra,
      })
      .select('id')
      .single();
  let { data, error } = await insert({ subject: row.subject ?? null });
  // Before migration 242 there is no subject column; never lose dedupe over it.
  if (error && (error.code === 'PGRST204' || error.code === '42703')) ({ data, error } = await insert({}));

  if (error) {
    if (error.code === '23505') return 'duplicate'; // unique violation on dedupe_key
    if (isMissingTable(error)) {
      console.warn('[email] email_deliveries missing — migration 100 not applied; sending without dedupe');
      return null;
    }
    console.error('[email] ledger insert failed:', error.message);
    return null;
  }
  return (data as { id: string }).id;
}

async function settle(
  sb: SupabaseClient,
  id: string | null,
  patch: { status: string; resend_id?: string | null; error?: string | null },
): Promise<void> {
  if (!id) return;
  const { error } = await sb.from('email_deliveries').update(patch).eq('id', id);
  if (error) console.error('[email] ledger update failed:', error.message);
}

// ── Recipient resolution ────────────────────────────────────────────────────

/**
 * The authoritative address is auth.users.email, not profiles.email — the
 * profile copy is written at signup and never re-synced, so it goes stale the
 * moment someone changes their login address.
 *
 * `email_confirmed_at` comes back from the same call, which is how we avoid a
 * separate "is this address verified" column and its inevitable drift.
 */
async function resolveRecipient(
  sb: SupabaseClient,
  userId: string,
): Promise<{ email: string | null; verified: boolean }> {
  try {
    const { data, error } = await sb.auth.admin.getUserById(userId);
    if (error || !data?.user) return { email: null, verified: false };
    return {
      email: data.user.email ?? null,
      verified: !!data.user.email_confirmed_at,
    };
  } catch (err) {
    console.error('[email] failed to resolve recipient:', err);
    return { email: null, verified: false };
  }
}

/** Default true. Turn off only if Supabase "Confirm email" is disabled and you accept the risk. */
function requireVerified(): boolean {
  return (process.env.EMAIL_REQUIRE_VERIFIED || 'true').trim() !== 'false';
}

function safeSubject(tpl: TemplateDef<any>, data: Record<string, unknown>): string | undefined {
  try {
    return tpl.subject(data);
  } catch {
    return undefined;
  }
}

/** Ledger a send that goes through renderAndSend() directly (the ops digest). */
export async function recordSent(row: {
  /** null for an address that is nobody's account. */
  userId: string | null;
  to: string;
  template: string;
  category: EmailCategory;
  resendId: string | null;
}): Promise<void> {
  const sb = service();
  if (!sb) return;
  const { error } = await sb.from('email_deliveries').insert({
    user_id: row.userId,
    to_email: row.to,
    template: row.template,
    category: row.category,
    resend_id: row.resendId,
    status: 'sent',
  });
  if (error && !isMissingTable(error)) console.error('[email] send not recorded:', error.message);
}

// ── Public API ──────────────────────────────────────────────────────────────

export interface DeliverInput {
  /** Recipient profile id. Used for preferences, cap and the unsubscribe token. */
  userId: string;
  /** Typed against the registry so a typo fails to compile, not at send time. */
  templateId: TemplateId;
  data: Record<string, unknown>;
  /**
   * Unique per logical event, e.g. `payment:<razorpay_id>` or
   * `stage:<projectId>:<stage>`. Without one, retries can double-send.
   */
  dedupeKey?: string;
  /** Skips the lookup when the caller already has the verified address. */
  toOverride?: string;
  /**
   * Files this send under a different opt-out category than the template's own.
   *
   * Exists for the `generic` fallback, which has no fixed subject matter: a
   * generic mail triggered by a chat message must obey the `message` opt-out,
   * not `project`. Every other caller should leave this alone.
   */
  categoryOverride?: EmailCategory;
}

export async function deliverEmail(input: DeliverInput): Promise<DeliveryResult> {
  if (!emailsEnabled()) return { sent: false, reason: 'disabled' };

  const tpl = getTemplate(input.templateId);
  if (!tpl) {
    console.error('[email] unknown template:', input.templateId);
    return { sent: false, reason: 'unknown_template' };
  }

  const sb = service();
  if (!sb) {
    console.warn('[email] SUPABASE_SERVICE_ROLE_KEY missing — cannot evaluate send policy');
    return { sent: false, reason: 'no_recipient' };
  }

  const category = input.categoryOverride ?? tpl.category;

  let to = input.toOverride ?? null;
  let verified = true;
  if (!to) {
    const recipient = await resolveRecipient(sb, input.userId);
    if (!recipient.email) return { sent: false, reason: 'no_recipient' };
    verified = recipient.verified;
    to = recipient.email;
  }

  if (!isValidEmail(to)) return { sent: false, reason: 'no_recipient' };

  const skip = async (reason: SkipReason): Promise<DeliveryResult> => {
    await recordSkip(sb, { userId: input.userId, to: to as string, template: tpl.id, category, reason });
    return { sent: false, reason };
  };

  if (templateDisabled(tpl.id)) {
    console.info('[email] template switched off via EMAIL_DISABLED_TEMPLATES:', tpl.id);
    return skip('template_disabled');
  }
  // Account/security mail still goes to an unconfirmed address — that IS the
  // confirmation path. Everything else waits until ownership is proven, so a
  // typo'd address never receives someone else's project details.
  if (!verified && requireVerified() && category !== 'account') return skip('unverified');
  if (await isSuppressed(sb, to)) return skip('suppressed');
  if (await optedOut(sb, input.userId, category)) return skip('opted_out');
  const capped = await overCap(sb, input.userId, category);
  if (capped) {
    console.info('[email] limit reached', { userId: input.userId, template: tpl.id, limit: capped });
    return skip(capped);
  }

  const claimed = await claim(sb, {
    userId: input.userId,
    to,
    template: tpl.id,
    category,
    dedupeKey: input.dedupeKey,
    subject: safeSubject(tpl, input.data),
  });
  if (claimed === 'duplicate') return { sent: false, reason: 'duplicate' };

  const result = await renderAndSend(tpl, input.data, to, {
    // Tier A carries no unsubscribe link — an "unsubscribe" footer on a
    // password reset reads as phishing and is not something we can honour.
    unsubscribeUrl: category === 'account' ? undefined : unsubscribeUrl(input.userId, category),
    idempotencyKey: input.dedupeKey,
  });

  if (result.sent) {
    await settle(sb, claimed, { status: 'sent', resend_id: result.id });
    return { sent: true, id: result.id };
  }
  await settle(sb, claimed, {
    status: result.reason === 'error' ? 'failed' : 'skipped',
    error: result.reason === 'error' ? (result.error ?? 'send failed') : result.reason,
  });
  return { sent: false, reason: 'send_failed', detail: result.reason };
}

/**
 * Render a template and hand it to Resend, with none of the policy checks.
 *
 * Used by deliverEmail() after it has decided, and directly by the admin
 * console's test send — where the whole point is to see the mail regardless of
 * the recipient's preferences.
 */
export async function renderAndSend(
  tpl: TemplateDef<any>,
  data: Record<string, unknown>,
  to: string,
  opts: {
    unsubscribeUrl?: string;
    idempotencyKey?: string;
    /**
     * Backfill absent fields from the template's sample.
     *
     * ONLY for the admin console, where a half-filled form should still render.
     * Never for a real send: a call site that forgot `recipientName` would
     * otherwise mail an actual user "Hi Ananya" — sample data is realistic
     * precisely so that mistake would look plausible and go unnoticed.
     */
    fillFromSample?: boolean;
  } = {},
) {
  const merged = opts.fillFromSample ? { ...(tpl.sample as Record<string, unknown>), ...data } : data;
  return sendEmail({
    to,
    subject: tpl.subject(merged),
    html: tpl.render(merged, { unsubscribeUrl: opts.unsubscribeUrl }),
    unsubscribeUrl: opts.unsubscribeUrl,
    idempotencyKey: opts.idempotencyKey,
    tags: { template: tpl.id, category: tpl.category, tier: tpl.tier },
  });
}

/**
 * Hour bucket for rollup dedupe keys.
 *
 * `message:${channelId}:${userId}:${hourBucket()}` gives "at most one message
 * email per conversation per hour" for free — the second message in the same
 * hour collides on dedupe_key and is dropped.
 */
export function hourBucket(date = new Date()): string {
  return date.toISOString().slice(0, 13); // YYYY-MM-DDTHH
}
