import type { SupabaseClient } from '@supabase/supabase-js';
import { socialHandleKey } from '@influnet/core';

export type LookupMatch = { userId: string; matchedBy: 'username' | 'instagram' };

/**
 * Who exactly holds this username and/or Instagram name. At most two people:
 * the username's holder first, then the Instagram account's owner if that is
 * someone else.
 *
 * Service role, because claims are readable only by their owner. It returns ids
 * and nothing else; what the caller may see still comes from the RPC.
 *
 * An Instagram name counts only when it is PROVEN and still the one on the
 * creator's profile. Anyone can type a famous name into their own profile, and
 * finding them by it would send a brand to an impostor.
 */
export async function findCreatorIds(
  admin: SupabaseClient,
  want: { username: string | null; instagram: string | null },
): Promise<LookupMatch[]> {
  const [byName, byClaim] = await Promise.all([
    want.username
      ? admin
          .from('influencer_profiles')
          .select('user_id')
          // Case-insensitive equality: `_` is a wildcard to ILIKE and common in usernames.
          .ilike('username', want.username.replace(/[\\%_]/g, '\\$&'))
          .limit(1)
      : null,
    want.instagram
      ? admin
          .from('social_account_claims')
          .select('user_id')
          .eq('platform', 'instagram')
          .eq('handle', want.instagram)
          .eq('status', 'verified')
          .limit(1)
      : null,
  ]);
  if (byName?.error) throw byName.error;
  if (byClaim?.error) throw byClaim.error;

  const out: LookupMatch[] = [];
  const named = byName?.data?.[0]?.user_id as string | undefined;
  if (named) out.push({ userId: named, matchedBy: 'username' });

  const owner = byClaim?.data?.[0]?.user_id as string | undefined;
  if (owner && owner !== named) {
    const { data, error } = await admin
      .from('influencer_profiles')
      .select('instagram_handle')
      .eq('user_id', owner)
      .maybeSingle();
    if (error) throw error;
    if (socialHandleKey('instagram', data?.instagram_handle) === want.instagram) {
      out.push({ userId: owner, matchedBy: 'instagram' });
    }
  }
  return out;
}
