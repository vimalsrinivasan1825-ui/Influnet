import { socialNetwork, type CreatorSocial } from '@influnet/core';
import { serviceRoleClient } from '@/lib/supabase/service';

/**
 * A creator's PROVEN networks with counts (migrations 209, 215), for public pages.
 * Never throws: on a database without 209 the page simply has no strip.
 */
export async function getCreatorSocials(client: any, userId: string): Promise<CreatorSocial[]> {
  try {
    const { data, error } = await client.rpc('get_creator_socials', { p_user_id: userId });
    return error || !Array.isArray(data) ? [] : (data as CreatorSocial[]).filter((r) => socialNetwork(r.platform));
  } catch {
    return [];
  }
}

/**
 * The creator's own list, accounts still to be verified included. Only ever call
 * this with the signed-in user's own id: the RPC trusts what it is given.
 */
export async function getOwnCreatorSocials(userId: string): Promise<CreatorSocial[]> {
  const admin = serviceRoleClient() as any;
  if (!admin) return [];
  const { data, error } = await admin.rpc('get_own_creator_socials', { p_user_id: userId });
  return error || !Array.isArray(data) ? [] : (data as CreatorSocial[]).filter((r) => socialNetwork(r.platform));
}
