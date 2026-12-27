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
  projects: '#1F6FE5',
  profile: '#1F6FE5',
  visitors: '#E8352B',
} as const;

/** The ground behind each scene, for TintGround. */
export const SCENE_TINT: Record<keyof typeof HOME_SCENE, [string, string]> = {
  money: ['#FFF7DF', '#F0B429'],
  profile: ['#E8F1FF', '#5C9DF5'],
  visitors: ['#FFEFEA', '#EE8573'],
  today: ['#E8F1FF', '#5C9DF5'],
};
