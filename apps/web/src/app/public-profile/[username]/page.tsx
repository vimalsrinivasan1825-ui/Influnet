import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { profileOrigin } from '@influnet/core';
import EditorialProfile from '@/components/public-profile/editorial/editorial-profile';
import DesignProfile from '@/components/public-profile/design/design-profile';
import { DESIGN_ART } from '@/components/public-profile/design/art';
import { drawDesign } from '@/lib/page-designs/draw';
import { ProfileVisitBeacon } from '@/components/public-profile/visit-beacon';
import { resolveMockMode } from '@/lib/public-profile/creator-profile';
import {
  sharedPublicCreator,
  sharedPublicCreatorExtras,
  sharedUsernameTaken,
} from '@/lib/public-profile/load-public-creator';
import { projectProfileForTier } from '@/lib/public-profile/tier-projection';
import { publicOrigin } from '@/lib/site';
import { creatorView } from '@/lib/public-profile/creator-view';
import { metadataFor, signedOutCta } from '../../[username]/creator-profile';
import { SignInFirst } from './sign-in-first';

/**
 * /<username> as a signed-out visitor sees it, prerendered.
 *
 * Nobody opens this address: proxy.ts serves it under /<username> when the
 * request carries no login (see lib/public-profile/signed-out-route.ts).
 *
 * It exists for the moment a creator with a large following shares their link.
 * Rendering the page per visitor cost enough CPU that one small container
 * managed about 14 a second (measured on dev, 2026-12-23). Signed-out visitors
 * all get the same page, so it is rendered once and handed out.
 *
 * It must never read cookies, headers or search params: any of them makes Next
 * render per request again. What it shows must match the signed-out branch of
 * [username]/page.tsx, which is why both build from the same functions.
 *
 * An edit reaches signed-out visitors within about two minutes at most: this
 * copy (30s, never served past `expireTime` in next.config.ts) on top of the
 * loader's own 60s. The creator, being signed in, always sees it live.
 */
export const revalidate = 30;

// Empty on purpose: every profile is rendered on its first visit, not at build.
export function generateStaticParams(): { username: string }[] {
  return [];
}

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  const profile = await sharedPublicCreator(username);
  if (profile) return metadataFor(profile);
  // Same title whether the name is a private business or nobody's.
  return { title: 'Profile | Influnet', robots: { index: false } };
}

export default async function SignedOutProfilePage({ params }: Props) {
  const { username } = await params;
  const profile = await sharedPublicCreator(username);
  if (!profile?.userId) {
    if (!(await sharedUsernameTaken(username))) notFound();
    // A business page is private: sign in first, as in BusinessProfile.
    return <SignInFirst username={username.toLowerCase()} />;
  }

  const extras = await sharedPublicCreatorExtras(profile.userId);
  const view = creatorView(profile, extras, {
    origin: profileOrigin(publicOrigin()),
    useMock: resolveMockMode(),
  });

  const cta = signedOutCta(profile.userId);
  const drawn = drawDesign(extras.pageDesign, view, {
    art: DESIGN_ART, levelUp: extras.levelUp, featured: extras.layout.featured, ...cta, embedded: false,
  });

  return (
    <>
      {drawn ? (
        <DesignProfile {...drawn} username={username} profileUrl={view.profileUrl} />
      ) : (
        <EditorialProfile
          // A signed-out visitor never sees the paid audience fields.
          data={projectProfileForTier(view, false)}
          layout={extras.layout}
          isOwner={false}
          startCustomizing={false}
          isPro={extras.ownerIsPro}
          {...cta}
          collaborationStats={extras.collaborationStats}
          levelUp={extras.levelUp}
          embedded={false}
        />
      )}
      <ProfileVisitBeacon username={username} />
    </>
  );
}
