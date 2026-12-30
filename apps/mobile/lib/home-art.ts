/**
 * Home's 3D pictures: one object per subject, and a larger scene for the page or
 * card about it. Real-life colours; the cards around them stay white.
 */
import type { ImageSourcePropType } from 'react-native';

export const HOME_ART = {
  money: require('@/assets/home3d/money.webp'),
  projects: require('@/assets/home3d/projects.webp'),
  views: require('@/assets/home3d/views.webp'),
  visitors: require('@/assets/home3d/visitors.webp'),
  proposal: require('@/assets/home3d/proposal.webp'),
  todo: require('@/assets/home3d/todo.webp'),
  requests: require('@/assets/home3d/requests.webp'),
  messages: require('@/assets/home3d/messages.webp'),
} satisfies Record<string, ImageSourcePropType>;

/** The pictures on a creator's own cards (home-cards.tsx) and in Home's search. */
export const CARD_ART = {
  views: require('@/assets/home-cards/link-views.webp'),
  socials: require('@/assets/home-cards/socials.webp'),
  projects: require('@/assets/home-cards/projects.webp'),
  taps: require('@/assets/home-cards/link-taps.webp'),
  requests: require('@/assets/home-cards/requests.webp'),
  money: require('@/assets/home-cards/money.webp'),
  paidSafely: require('@/assets/home-cards/paid-safely.webp'),
  support: require('@/assets/home-cards/support.webp'),
  campaigns: require('@/assets/home-cards/campaigns.webp'),
  profile: require('@/assets/home-cards/profile.webp'),
  verified: require('@/assets/home-cards/verified.webp'),
  calendar: require('@/assets/home-cards/calendar.webp'),
  proposal: require('@/assets/home3d/proposal.webp'),
} satisfies Record<string, ImageSourcePropType>;

/** Network logos as 3D tiles, and the grey ones for an account not connected yet. */
export const SOCIAL_ART: Record<string, { on: ImageSourcePropType; off: ImageSourcePropType }> = {
  instagram: { on: require('@/assets/home3d/social-instagram.webp'), off: require('@/assets/home3d/social-instagram-off.webp') },
  youtube: { on: require('@/assets/home3d/social-youtube.webp'), off: require('@/assets/home3d/social-youtube-off.webp') },
  facebook: { on: require('@/assets/home3d/social-facebook.webp'), off: require('@/assets/home3d/social-facebook-off.webp') },
  twitter: { on: require('@/assets/home3d/social-twitter.webp'), off: require('@/assets/home3d/social-twitter-off.webp') },
  threads: { on: require('@/assets/home3d/social-threads.webp'), off: require('@/assets/home3d/social-threads-off.webp') },
  linkedin: { on: require('@/assets/home3d/social-linkedin.webp'), off: require('@/assets/home3d/social-linkedin-off.webp') },
};

/** The cards for a first request, project and payment. */
export const FIRST_ART = {
  request: require('@/assets/home3d/first-request.webp'),
  project: require('@/assets/home3d/first-project.webp'),
  payment: require('@/assets/home3d/first-payment.webp'),
} satisfies Record<string, ImageSourcePropType>;

export type HomeArt = keyof typeof HOME_ART;

export const HOME_SCENE = {
  money: require('@/assets/home3d/scene-money.webp'),
  profile: require('@/assets/home3d/scene-profile.webp'),
  visitors: require('@/assets/home3d/scene-visitors.webp'),
  today: require('@/assets/home3d/scene-today.webp'),
} satisfies Record<string, ImageSourcePropType>;

/** Chart colour per subject, taken from its object. Buttons and counts stay pink. */
export const SUBJECT = {
  money: '#F2A900',
  projects: '#D90B7C',
  profile: '#D90B7C',
  visitors: '#E8352B',
} as const;

/** The ground behind each scene, for TintGround. */
export const SCENE_TINT: Record<keyof typeof HOME_SCENE, [string, string]> = {
  money: ['#FFF7DF', '#F0B429'],
  profile: ['#FDEBF4', '#F07DB6'],
  visitors: ['#FFEFEA', '#EE8573'],
  today: ['#E8F1FF', '#5C9DF5'],
};
