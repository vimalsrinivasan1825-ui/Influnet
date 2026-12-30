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
  plane: require('@/assets/art/plane.webp'),
  coin: require('@/assets/art/coin.webp'),
  badge: require('@/assets/art/badge.webp'),
  trophy: require('@/assets/art/trophy.webp'),
  movie: require('@/assets/art/movie.webp'),
  cricket: require('@/assets/art/cricket.webp'),
  palette: require('@/assets/art/palette.webp'),
  headphones: require('@/assets/art/headphones.webp'),
  earth: require('@/assets/art/earth.webp'),
  coffee: require('@/assets/art/coffee.webp'),
  reel: require('@/assets/art/reel.webp'),
  story: require('@/assets/art/story.webp'),
  post: require('@/assets/art/post.webp'),
  video: require('@/assets/art/video.webp'),
  event: require('@/assets/art/event.webp'),
} satisfies Record<string, ImageSourcePropType>;

/** The one ground every object sits on. Colour comes from the object. */
export const TILE_BG = '#F3F3F5';

/**
 * Keyed by the category tags in @influnet/core NICHES, then by the short
 * lowercase keys campaigns are saved with (app/campaigns/new.tsx).
 */
const TOPICS: Record<string, ImageSourcePropType> = {
  'Fashion & Beauty': ART.makeup,
  'Tech & Gadgets': ART.tech,
  'Food & Cooking': ART.food,
  Travel: ART.travel,
  'Fitness & Health': ART.fitness,
  Gaming: ART.gaming,
  Finance: ART.finance,
  Lifestyle: ART.coffee,
  Education: ART.education,
  Entertainment: ART.movie,
  Sports: ART.cricket,
  Parenting: ART.parenting,
  'Home Decor': ART.home,
  'Art & Design': ART.palette,
  Music: ART.headphones,
  Comedy: ART.comedy,
  Business: ART.briefcase,
  Environment: ART.earth,
  fashion: ART.bag,
  beauty: ART.makeup,
  tech: ART.tech,
  food: ART.food,
  travel: ART.travel,
  fitness: ART.fitness,
  lifestyle: ART.bag,
  gaming: ART.gaming,
  // INDUSTRIES in @influnet/core, for a brand with no logo.
  'Fashion & Apparel': ART.bag,
  'Beauty & Personal Care': ART.makeup,
  'Food & Beverage': ART.food,
  Technology: ART.tech,
  'Healthcare & Wellness': ART.fitness,
  'Travel & Hospitality': ART.travel,
  'Home & Lifestyle': ART.home,
  'Entertainment & Media': ART.camera,
  'Sports & Fitness': ART.fitness,
  'Real Estate': ART.home,
};

/** For work with no topic we recognise. None of these claims a subject. */
const NEUTRAL: ImageSourcePropType[] = [
  ART.megaphone,
  ART.camera,
  ART.gift,
  ART.rocket,
];

/** COLLAB_TYPES in @influnet/core. */
export const FORMAT_ART: Record<string, ImageSourcePropType> = {
  Reel: ART.reel, Story: ART.story, Post: ART.post, 'YouTube Video': ART.video, 'Event Appearance': ART.event,
};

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

/** What each project stage is about. Keyed by stage; short flows included. */
const STAGE_ART: Record<string, ImageSourcePropType> = {
  collaboration_started: ART.rocket,
  project_discussion: ART.chat,
  advance_payment: ART.coin,
  content_planning: ART.calendar,
  content_confirmation: ART.badge,
  shooting_in_progress: ART.camera,
  editing_in_progress: ART.camera,
  sent_for_review: ART.search,
  revisions: ART.chat,
  final_approval: ART.badge,
  final_payment: ART.coin,
  project_completed: ART.trophy,
  quick_agreement: ART.chat,
  quick_delivery: ART.camera,
  quick_payment: ART.coin,
};

export function stageArt(stage: string): ImageSourcePropType {
  return STAGE_ART[stage] ?? ART.rocket;
}
