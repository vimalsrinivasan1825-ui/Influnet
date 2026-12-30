/**
 * The Level Up pictures: ten level medals, six badges, and the star. Every one
 * also has a grey twin for "not yet": iOS cannot desaturate an image at runtime.
 */
import type { ImageSourcePropType } from 'react-native';
import { BadgeCheck, FolderPlus, MessageCircle, Smartphone, Star, UserPen } from 'lucide-react-native';
import type { BadgeKey, StarAction } from '@influnet/core';

export const LEVEL_ART: Record<string, ImageSourcePropType> = {
  debut: require('../assets/level-up/debut.webp'),
  on_the_radar: require('../assets/level-up/on_the_radar.webp'),
  scroll_stopper: require('../assets/level-up/scroll_stopper.webp'),
  crowd_puller: require('../assets/level-up/crowd_puller.webp'),
  trendsetter: require('../assets/level-up/trendsetter.webp'),
  blaze: require('../assets/level-up/blaze.webp'),
  vip: require('../assets/level-up/vip.webp'),
  superstar: require('../assets/level-up/superstar.webp'),
  titan: require('../assets/level-up/titan.webp'),
  goat: require('../assets/level-up/goat.webp'),
};

export const LEVEL_ART_LOCKED: Record<string, ImageSourcePropType> = {
  debut: require('../assets/level-up/debut-locked.webp'),
  on_the_radar: require('../assets/level-up/on_the_radar-locked.webp'),
  scroll_stopper: require('../assets/level-up/scroll_stopper-locked.webp'),
  crowd_puller: require('../assets/level-up/crowd_puller-locked.webp'),
  trendsetter: require('../assets/level-up/trendsetter-locked.webp'),
  blaze: require('../assets/level-up/blaze-locked.webp'),
  vip: require('../assets/level-up/vip-locked.webp'),
  superstar: require('../assets/level-up/superstar-locked.webp'),
  titan: require('../assets/level-up/titan-locked.webp'),
  goat: require('../assets/level-up/goat-locked.webp'),
};

export const BADGE_ART: Record<BadgeKey, ImageSourcePropType> = {
  verified: require('../assets/level-up/verified.webp'),
  fast_replier: require('../assets/level-up/fast_replier.webp'),
  first_collab: require('../assets/level-up/first_collab.webp'),
  top_rated: require('../assets/level-up/top_rated.webp'),
  everywhere: require('../assets/level-up/everywhere.webp'),
  portfolio_pro: require('../assets/level-up/portfolio_pro.webp'),
};

export const BADGE_ART_LOCKED: Record<BadgeKey, ImageSourcePropType> = {
  verified: require('../assets/level-up/verified-locked.webp'),
  fast_replier: require('../assets/level-up/fast_replier-locked.webp'),
  first_collab: require('../assets/level-up/first_collab-locked.webp'),
  top_rated: require('../assets/level-up/top_rated-locked.webp'),
  everywhere: require('../assets/level-up/everywhere-locked.webp'),
  portfolio_pro: require('../assets/level-up/portfolio_pro-locked.webp'),
};

export const STAR_ART: ImageSourcePropType = require('../assets/level-up/star.webp');

/** One sign for each way a star is earned. */
export const STAR_ICON: Record<StarAction, typeof Star> = { open: Smartphone, reply: MessageCircle, verify: BadgeCheck, portfolio: FolderPlus, rated: Star, setup: UserPen };
