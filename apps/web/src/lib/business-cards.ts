import { createServerClient } from '@/lib/supabase/server';
import { brandShowsVerified } from '@/lib/brand-badge';

/**
 * The display card for a set of businesses: name, logo, profile slug.
 *
 * Why this exists: `authenticated` holds column-level SELECT on
 * `business_profiles` for only (user_id, company_name, industry,
 * approval_status) — migration 053. Asking the CALLER's client for `username`
 * or `logo_url` does not return nulls, it fails the entire query with 42501,
 * and code that ignores `error` then renders blank names. That is how "who
 * viewed your profile" showed every viewer anonymously and a brand's Home card
 * came back empty.
 *
 * The service-role read is deliberately narrow — display columns and the
 * approval status creators are already told about, never
 * GST, address, contact or budget — and CALLERS MUST ONLY PASS IDS THE USER
 * ALREADY HAS A RELATIONSHIP WITH (a row they could read under RLS, or a
 * verified conversation partner). The slug is safe to hand out on those terms:
 * /b/<username> enforces its own relationship gate (get_business_eligibility).
 */
export interface BusinessCard {
  userId: string;
  companyName: string | null;
  username: string | null;
  logoUrl: string | null;
  approvalStatus: string | null;
}

export async function businessCards(ids: string[]): Promise<Map<string, BusinessCard>> {
  const out = new Map<string, BusinessCard>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0 || !process.env.SUPABASE_SERVICE_ROLE_KEY) return out;

  const { data, error } = await createServerClient()
    .from('business_profiles')
    .select('user_id, company_name, username, logo_url, approval_status')
    .in('user_id', unique);
  if (error || !data) return out;

  for (const row of data as {
    user_id: string;
    company_name: string | null;
    username: string | null;
    logo_url: string | null;
    approval_status: string | null;
  }[]) {
    out.set(row.user_id, {
      userId: row.user_id,
      companyName: row.company_name,
      username: row.username,
      logoUrl: row.logo_url,
      approvalStatus: row.approval_status,
    });
  }
  return out;
}

/** Who is behind a campaign, for a creator deciding whether to apply. */
export interface CampaignBrand {
  name: string;
  /** Slug of the brand's page, or null when it has none. */
  username: string | null;
  logoUrl: string | null;
  industry: string | null;
  city: string | null;
  about: string | null;
  verified: boolean;
}

/**
 * CALLERS MUST HAVE CHECKED THAT THE VIEWER MAY SEE THE CAMPAIGN. Never add
 * contact details here: those stay behind reveal_business_contact().
 */
export async function campaignBrand(businessUserId: string, fallbackName?: string | null): Promise<CampaignBrand | null> {
  if (!businessUserId || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const serviceClient = createServerClient();
  const [{ data, error }, { data: owner }] = await Promise.all([
    serviceClient
      .from('business_profiles')
      .select('company_name, username, logo_url, industry, city, mission, brand_story, trusted_partner, approval_status')
      .eq('user_id', businessUserId)
      .maybeSingle(),
    serviceClient.from('profiles').select('verification_status').eq('id', businessUserId).maybeSingle(),
  ]);
  if (error || !data) return null;
  const b = data as unknown as {
    company_name: string | null; username: string | null; logo_url: string | null; industry: string | null;
    city: string | null; mission: string | null; brand_story: string | null; trusted_partner: boolean | null;
    approval_status: string | null;
  };
  return {
    name: b.company_name || fallbackName || 'Brand',
    username: b.username || null,
    logoUrl: b.logo_url,
    industry: b.industry,
    city: b.city,
    about: b.mission || b.brand_story,
    verified: brandShowsVerified({
      badged: Boolean(b.trusted_partner) || (owner as { verification_status?: string } | null)?.verification_status === 'verified',
      approvalStatus: b.approval_status,
    }),
  };
}
