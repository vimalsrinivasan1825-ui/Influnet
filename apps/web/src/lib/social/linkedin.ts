// LinkedIn handler, via Apify. Personal profiles and company pages are two
// different actors; a stored handle of "company/name" says which one it is.
//
// Checked live 2026-12-23/24: the profile actor returns `about`, `followerCount`
// and, only sometimes, `websites`. LinkedIn shows the Contact info website
// mostly to signed-in people, so About is the place that can be relied on.

import { normalizeSocialHandle, socialProfileUrl } from '@influnet/core';
import { SocialProviderError, toNumber, type SocialHandler, type SocialProfile } from './types';
import { ACTORS, isActorError, isApifyConfigured, isDemoOutput, runActor } from './apify';

const PLATFORM = 'linkedin' as const;
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

const normalizeHandle = (raw: string | null | undefined) =>
  normalizeSocialHandle(PLATFORM, raw)?.toLowerCase() ?? null;
const profileUrl = (handle: string) => socialProfileUrl(PLATFORM, handle) ?? 'https://www.linkedin.com/';

async function fetchProfile(rawHandle: string): Promise<SocialProfile | null> {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return null;
  if (!isApifyConfigured()) {
    throw new SocialProviderError(PLATFORM, 'unauthorized', 'APIFY_TOKEN is not configured');
  }

  const url = profileUrl(handle);
  const isPage = handle.includes('/');
  const items = isPage
    ? await runActor(PLATFORM, ACTORS.linkedinCompany(), { companies: [url] })
    : await runActor(PLATFORM, ACTORS.linkedin(), {
        profileScraperMode: 'Profile details no email ($4 per 1k)',
        queries: [url],
      });
  if (isDemoOutput(items)) {
    throw new SocialProviderError(PLATFORM, 'not_supported', 'The LinkedIn actor returned demo output');
  }

  const p = items.find((i) => !isActorError(i));
  if (!p) return null;
  const name = text(p.name) ?? text([p.firstName, p.lastName].filter(Boolean).join(' '));
  if (!name) return null;

  const websites: unknown[] = Array.isArray(p.websites) ? p.websites : [];
  return {
    platform: PLATFORM,
    handle,
    url,
    displayName: name,
    biography: text(p.about) ?? text(p.description),
    links: [...websites.map((w: any) => (typeof w === 'string' ? w : w?.url ?? w?.link)), p.website, p.callToActionUrl].filter(
      (l): l is string => typeof l === 'string' && !!l,
    ),
    followerCount: toNumber(p.followerCount),
    avatarUrl: text(p.photo) ?? text(p.logo),
    isVerified: null,
    isPrivate: false,
    postsCount: null,
    recentPosts: [],
  };
}

export const linkedinHandler: SocialHandler = {
  platform: PLATFORM,
  supported: true,
  isConfigured: isApifyConfigured,
  normalizeHandle,
  profileUrl,
  fetchProfile,
};
