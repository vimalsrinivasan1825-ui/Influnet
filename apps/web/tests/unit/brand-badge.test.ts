import { describe, it, expect, vi, beforeEach } from 'vitest';
import { brandShowsVerified } from '@/lib/brand-badge';
import { campaignBrand, businessCards } from '@/lib/business-cards';

const rows = vi.hoisted(() => ({ business: {} as Record<string, unknown>, owner: {} as Record<string, unknown> }));

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: table === 'business_profiles' ? rows.business : rows.owner, error: null }),
        }),
        in: async () => ({ data: [rows.business], error: null }),
      }),
    }),
  }),
}));

beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  rows.business = { user_id: 'b1', company_name: 'Brand', trusted_partner: false, approval_status: 'approved' };
  rows.owner = { verification_status: 'verified' };
});

describe('a brand’s Verified tick', () => {
  it('needs the badge and approval', () => {
    expect(brandShowsVerified({ badged: true, approvalStatus: 'approved' })).toBe(true);
    expect(brandShowsVerified({ badged: false, approvalStatus: 'approved' })).toBe(false);
    for (const approvalStatus of ['pending_review', 'rejected', null, undefined]) {
      expect(brandShowsVerified({ badged: true, approvalStatus })).toBe(false);
    }
  });

  it('is off on a campaign while the brand waits for review, even for a trusted partner', async () => {
    expect((await campaignBrand('b1'))?.verified).toBe(true);
    rows.business.approval_status = 'pending_review';
    rows.business.trusted_partner = true;
    expect((await campaignBrand('b1'))?.verified).toBe(false);
  });

  it('gets the approval status from the brand card', async () => {
    expect((await businessCards(['b1'])).get('b1')?.approvalStatus).toBe('approved');
  });
});
