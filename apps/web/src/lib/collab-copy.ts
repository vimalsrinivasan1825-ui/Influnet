/**
 * The words and pictures of the first collab that the team changed (migration 290).
 *
 * The app has all of them built in and asks for nothing extra: what differs travels
 * inside GET /api/first-collab, which the screens already load. The newest version is
 * kept in memory for a minute, so showing it to everyone costs one small read a
 * minute, and a change reaches the app about a minute after it is published.
 */
import { cleanCollabCopy, formatPrice, type CollabCopy, type FirstCollabTerms } from '@influnet/core';
import { captureException } from '@/lib/observability';
import { serviceRoleClient } from '@/lib/service-client';

export const COLLAB_IMAGES = 'app-images';
const KEEP_MS = 60_000;

const db = () => {
  const client = serviceRoleClient() as any;
  if (!client) throw new Error('Service role key is not configured');
  return client;
};

/** Where our own uploads live: the only address a picture may have. */
export const collabImageBase = () => db().storage.from(COLLAB_IMAGES).getPublicUrl('').data.publicUrl as string;

type Extras = Pick<FirstCollabTerms, 'copy' | 'pro_price'>;
let kept: { at: number; extras: Extras } | null = null;
/** After publishing: this server shows it at once, the others within the minute. */
export const forgetCollabCopy = () => { kept = null; };

const LENGTH: Record<number, string> = { 30: 'a month', 365: 'a year', 366: 'a year' };

/** Never throws: without it the app simply shows its built-in words. */
export async function collabExtras(): Promise<Extras> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.extras;
  try {
    const [copy, billing] = await Promise.all([
      db().from('first_collab_copy').select('text, art').order('version', { ascending: false }).limit(1).maybeSingle(),
      db().from('billing_settings').select('*').maybeSingle(),
    ]);
    if (copy.error) throw copy.error;
    const changed: CollabCopy = cleanCollabCopy(copy.data, collabImageBase()).copy;
    const paise = billing.data?.pro_price_paise;
    const length = LENGTH[billing.data?.pro_period_days ?? 30];
    const extras: Extras = {
      ...(Object.keys(changed.text).length || Object.keys(changed.art).length ? { copy: changed } : {}),
      ...(paise && length ? { pro_price: `${formatPrice(paise, billing.data.pro_currency)} ${length}${Number(billing.data.pro_gst_percent) > 0 ? ' + GST' : ''}` } : {}),
    };
    kept = { at: Date.now(), extras };
    return extras;
  } catch (error) {
    captureException(error, { tags: { feature: 'first_collab', step: 'copy' } });
    return kept?.extras ?? {};
  }
}

export interface CopyVersion { version: number; text: CollabCopy['text']; art: CollabCopy['art']; note: string | null; created_at: string; by_name: string | null }

/** The newest first. What is live is the first one; none at all means the built-in words. */
export async function collabCopyHistory(limit = 20): Promise<CopyVersion[]> {
  const { data, error } = await db().from('first_collab_copy').select('version, text, art, note, created_at, who:profiles(name)').order('version', { ascending: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map(({ who, ...v }: any) => ({ ...v, by_name: who?.name ?? null }));
}

/** False when somebody else published since `base` was read. */
export async function publishCollabCopy(copy: CollabCopy, base: number, note: string | null, by: string): Promise<boolean> {
  const { error } = await db().from('first_collab_copy').insert({ follows: base, text: copy.text, art: copy.art, note, created_by: by });
  if (error?.code === '23505') return false;
  if (error) throw error;
  forgetCollabCopy();
  return true;
}
