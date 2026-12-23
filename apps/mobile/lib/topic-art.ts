/**
 * One 3D object and one pastel ground per topic, bundled with the app.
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

export const PASTEL = {
  pink: '#FFE0EC',
  lilac: '#E8E1FF',
  peach: '#FFE8D6',
  mint: '#DAF3E5',
  sky: '#DBEBFF',
  butter: '#FFF1C9',
} as const;

export interface TopicArt {
  image: ImageSourcePropType;
  bg: string;
}

const art = (image: keyof typeof ART, bg: keyof typeof PASTEL): TopicArt => ({ image: ART[image], bg: PASTEL[bg] });

/** Keyed by the category tags in @influnet/core NICHES. */
const TOPICS: Record<string, TopicArt> = {
  'Fashion & Beauty': art('makeup', 'pink'),
  'Tech & Gadgets': art('tech', 'lilac'),
  'Food & Cooking': art('food', 'butter'),
  Travel: art('travel', 'sky'),
  'Fitness & Health': art('fitness', 'mint'),
  Gaming: art('gaming', 'lilac'),
  Finance: art('finance', 'mint'),
  Lifestyle: art('bag', 'peach'),
  Education: art('education', 'sky'),
  Entertainment: art('comedy', 'pink'),
  Sports: art('fitness', 'sky'),
  Parenting: art('parenting', 'mint'),
  'Home Decor': art('home', 'peach'),
  'Art & Design': art('camera', 'lilac'),
  Comedy: art('comedy', 'sky'),
  Business: art('briefcase', 'butter'),
  Environment: art('home', 'mint'),
};

/** For work with no topic we recognise. None of these claims a subject. */
const NEUTRAL: TopicArt[] = [
  art('megaphone', 'butter'),
  art('camera', 'sky'),
  art('gift', 'lilac'),
  art('rocket', 'mint'),
];

export function topicArt(topic: string): TopicArt {
  return TOPICS[topic] ?? NEUTRAL[0];
}

/** The first tag that has art, or a neutral object fixed by the id. */
export function campaignArt(categories: string[] | null | undefined, id: string): TopicArt {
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
