/**
 * Whether to show a brand's "Verified" tick.
 *
 * The badge (verification) and approval are decided separately, so a business
 * can hold the badge while still waiting for review, and creators would read
 * "Verified" on its page and "Not verified yet" on its request. The tick needs
 * both. Nothing stored changes.
 */
export function brandShowsVerified(brand: {
  /** Has the badge: trusted partner, verified status, or `verified_badge`. */
  badged: boolean;
  approvalStatus: string | null | undefined;
}): boolean {
  return brand.badged && brand.approvalStatus === 'approved';
}
