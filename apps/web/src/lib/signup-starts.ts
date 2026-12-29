/**
 * People who confirmed their phone but have no account yet (migration 239), so
 * they can be written to if they drop off. Nothing here may fail a signup.
 */
import { toE164India } from '@influnet/core';
import { logger } from '@/lib/logger';
import { serviceRoleClient } from '@/lib/supabase/service';

const KEEP_DAYS = 60;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function rememberSignupStart(phone: unknown, about: unknown): Promise<void> {
  try {
    const a = (about && typeof about === 'object' ? about : {}) as Record<string, unknown>;
    const email = text(a.email, 254).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return;
    const number = toE164India(text(phone, 20));
    const admin = serviceRoleClient();
    if (!number || !admin) return;
    const { error } = await admin.from('signup_starts').upsert(
      {
        phone: number,
        email,
        name: text(a.name, 120) || null,
        role: a.role === 'influencer' || a.role === 'business_owner' ? a.role : null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'phone' },
    );
    if (error) logger.error('signup-starts: not saved', { error: error.message });
  } catch (err) {
    logger.error('signup-starts: not saved', { error: String(err) });
  }
}

/** The account exists, so there is nobody left to remind. */
export async function forgetSignupStart(phone: unknown): Promise<void> {
  try {
    const number = toE164India(text(phone, 20));
    if (!number) return;
    await serviceRoleClient()?.from('signup_starts').delete().eq('phone', number);
  } catch (err) {
    logger.error('signup-starts: not removed', { error: String(err) });
  }
}

export async function purgeSignupStarts(): Promise<void> {
  const before = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
  const res = await serviceRoleClient()?.from('signup_starts').delete().lt('updated_at', before);
  if (res?.error) logger.error('signup-starts: purge failed', { error: res.error.message });
}
