import { buildCreatorProfileView, type RawPublicProfile } from './creator-profile';
import type { PublicCreatorExtras } from './load-public-creator';
import { applySectionVisibility } from './profile-layout-view';

/** The page's data before the plan gate, with the owner's hidden sections removed. */
export function creatorView(
  profile: RawPublicProfile,
  extras: PublicCreatorExtras,
  { origin, useMock }: { origin: string; useMock: boolean },
) {
  const { instagram, youtube, reviews, portfolio, visibility, socials, autoCollaborations } = extras;
  const view = buildCreatorProfileView(profile, {
    useMock, instagram, youtube, reviews, origin, autoCollaborations, portfolio, socials,
  });
  /**
   * Gated here, not inside buildCreatorProfileView. The owner's toggle hides
   * three CONTENT sections, not the numbers derived alongside them — follower
   * count, engagement rate and audience split come off the same Instagram/
   * YouTube snapshots and stay visible even with "Recent posts" switched off.
   * Stripping the arrays after the view is built keeps that distinction
   * without threading a visibility flag through every stat computation.
   */
  applySectionVisibility(view, visibility);
  view.publicEmail = extras.publicEmail;
  return view;
}
