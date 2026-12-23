/**
 * One 3D object per topic, bundled with the app.
 *
 * Campaigns and projects have no picture of their own. The object says what the
 * work is about; it never stands in for a photo of the brand's product.
 */
import type { ImageSourcePropType } from 'react-native';
import type { ProjectGlyph } from '@/lib/project-icon';
import { hashSeed } from '@/lib/seed';

export const ART = {
  bag: require('@/assets/art/bag.webp'),
  makeup: require('@/assets/art/makeup.webp'),
  food: require('@/assets/art/food.webp'),
  travel: require('@/assets/art/travel.webp'),
  fitness: require('@/assets/art/fitness.webp'),
  tech: require('@/assets/art/tech.webp'),
  home: require('@/assets/art/home.webp'),
  comedy: require('@/assets/art/comedy.webp'),
  finance: require('@/assets/art/finance.webp'),
  parenting: require('@/assets/art/parenting.webp'),
  gaming: require('@/assets/art/gaming.webp'),
  education: require('@/assets/art/education.webp'),
  chat: require('@/assets/art/chat.webp'),
  camera: require('@/assets/art/camera.webp'),
  megaphone: require('@/assets/art/megaphone.webp'),
  briefcase: require('@/assets/art/briefcase.webp'),
  rocket: require('@/assets/art/rocket.webp'),
  gift: require('@/assets/art/gift.webp'),
  calendar: require('@/assets/art/calendar.webp'),
  search: require('@/assets/art/search.webp'),
} satisfies Record<string, ImageSourcePropType>;

/** The one ground every object sits on. Colour comes from the object. */
export const TILE_BG = '#F3F3F5';

/** Keyed by the category tags in @influnet/core NICHES. */
const TOPICS: Record<string, ImageSourcePropType> = {
  'Fashion & Beauty': ART.makeup,
  'Tech & Gadgets': ART.tech,
  'Food & Cooking': ART.food,
  Travel: ART.travel,
  'Fitness & Health': ART.fitness,
  Gaming: ART.gaming,
  Finance: ART.finance,
  Lifestyle: ART.bag,
  Education: ART.education,
  Entertainment: ART.comedy,
  Sports: ART.fitness,
  Parenting: ART.parenting,
  'Home Decor': ART.home,
  'Art & Design': ART.camera,
  Comedy: ART.comedy,
  Business: ART.briefcase,
  Environment: ART.home,
};

/** For work with no topic we recognise. None of these claims a subject. */
const NEUTRAL: ImageSourcePropType[] = [
  ART.megaphone,
  ART.camera,
  ART.gift,
  ART.rocket,
];

export function topicArt(topic: string): ImageSourcePropType {
  return TOPICS[topic] ?? NEUTRAL[0];
}

/** The first tag that has art, or a neutral object fixed by the id. */
export function campaignArt(categories: string[] | null | undefined, id: string): ImageSourcePropType {
  const known = categories?.find((c) => TOPICS[c]);
  return known ? TOPICS[known] : NEUTRAL[hashSeed(id) % NEUTRAL.length];
}

/** Projects are classified from their title (lib/project-icon.ts). */
export const PROJECT_ART: Record<ProjectGlyph, ImageSourcePropType> = {
  video: ART.camera,
  beauty: ART.makeup,
  fashion: ART.bag,
  footwear: ART.bag,
  food: ART.food,
  travel: ART.travel,
  tech: ART.tech,
  fitness: ART.fitness,
  jewellery: ART.gift,
  home: ART.home,
  general: ART.rocket,
  briefcase: ART.briefcase,
  clipboard: ART.calendar,
  crate: ART.gift,
  megaphone: ART.megaphone,
  spark: ART.camera,
};
