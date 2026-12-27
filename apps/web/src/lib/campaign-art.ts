/**
 * One 3D object per topic, the same pictures as the app
 * (apps/mobile/lib/topic-art.ts). It says what the work is about and never
 * stands in for a photo of the brand's product.
 */
const TOPICS: Record<string, string> = {
  'Fashion & Beauty': 'makeup', 'Tech & Gadgets': 'tech', 'Food & Cooking': 'food', Travel: 'travel', 'Fitness & Health': 'fitness',
  Gaming: 'gaming', Finance: 'finance', Lifestyle: 'bag', Education: 'education', Entertainment: 'comedy', Sports: 'fitness',
  Parenting: 'parenting', 'Home Decor': 'home', 'Art & Design': 'camera', Comedy: 'comedy', Business: 'briefcase', Environment: 'home',
  fashion: 'bag', beauty: 'makeup', tech: 'tech', food: 'food', travel: 'travel', fitness: 'fitness', lifestyle: 'bag', gaming: 'gaming',
};
/** For work with no topic we recognise. The order matches the app's. */
const NEUTRAL = ['megaphone', 'camera', 'gift', 'rocket'];

const hash = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};

export const artSrc = (name: string) => `/campaigns/${name}.webp`;
export const topicArt = (topic: string) => artSrc(TOPICS[topic] ?? NEUTRAL[0]);
/** The first tag that has a picture, or a neutral one fixed by the id. */
export function campaignArt(categories: string[] | null | undefined, id: string): string {
  const known = categories?.find((c) => TOPICS[c]);
  return known ? topicArt(known) : artSrc(NEUTRAL[hash(id) % NEUTRAL.length]);
}
