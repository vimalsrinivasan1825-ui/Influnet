/** The 3D pictures of the Pro screens: the crown, one per way to pay, one per thing Pro lifts. */
import type { ImageSourcePropType } from 'react-native';
import type { PlanPerkKey } from '@influnet/core';

export const CROWN = require('@/assets/pro/crown.webp') as ImageSourcePropType;

export const PRO_ART = {
  play: require('@/assets/job/coin.webp'),
  card: require('@/assets/job/money.webp'),
  web: require('@/assets/job/laptop.webp'),
  team: require('@/assets/home3d/requests.webp'),
  /** The team is looking at the receipt. */
  check: require('@/assets/job/plan.webp'),
  wait: require('@/assets/home3d/messages.webp'),
  on: require('@/assets/job/rocket.webp'),
  verified: require('@/assets/level-up/star.webp'),
} satisfies Record<string, ImageSourcePropType>;

export const PERK_ART: Record<PlanPerkKey, ImageSourcePropType> = {
  applications: require('@/assets/art/megaphone.webp'),
  viewers: require('@/assets/home3d/views.webp'),
  contacts: require('@/assets/home3d/first-request.webp'),
  portfolio: require('@/assets/job/camera.webp'),
  peers: require('@/assets/home3d/messages.webp'),
  invoices: require('@/assets/home3d/proposal.webp'),
  pins: require('@/assets/job/plan.webp'),
};

/** The light gold ground behind the crown, for TintGround. */
export const GOLD_TINT: [string, string] = ['#FFF6DC', '#F3BE45'];
