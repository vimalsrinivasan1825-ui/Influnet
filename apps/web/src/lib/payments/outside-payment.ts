/**
 * Payments made outside Razorpay (migration 230): reading them back, and the
 * private screenshots that go with them. The rules (who may claim, who may
 * confirm, the amount) live in the database functions, not here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OutsidePaymentClaim } from '@influnet/core';
import { serviceRoleClient } from '@/lib/supabase/service';

export const PROOF_BUCKET = 'project-assets';
const PROOF_LINK_SECONDS = 60 * 60;

/**
 * A project's claims, newest first. `supabase` is the caller's own client, so
 * row security decides what they see; only then are the screenshots signed.
 */
export async function outsidePaymentClaims(supabase: SupabaseClient, projectId: number): Promise<OutsidePaymentClaim[]> {
  const { data, error } = await supabase
    .from('project_payment_claims')
    .select('id, stage_key, amount, method, reference, proof_path, status, reject_reason, created_at, answered_at')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error || !data?.length) return [];

  const paths = data.map((c) => c.proof_path).filter((p): p is string => !!p);
  const admin = paths.length ? serviceRoleClient() : null;
  const { data: signed } = admin
    ? await admin.storage.from(PROOF_BUCKET).createSignedUrls(paths, PROOF_LINK_SECONDS)
    : { data: null };
  const linkFor = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  return data.map(({ proof_path, amount, ...claim }) => ({
    ...claim,
    amount: amount / 100,
    proof_url: (proof_path && linkFor.get(proof_path)) || null,
  })) as OutsidePaymentClaim[];
}
