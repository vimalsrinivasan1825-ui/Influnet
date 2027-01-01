/** The looks a public page can have. Which are open, and any price, come from the server. */
import type { ImageSourcePropType } from 'react-native';
import { NICHE_DESIGNS, type DesignKind, type NicheDesignKey } from '@influnet/core/page-designs';

export interface PageDesign {
  id: DesignKind;
  name: string;
  /** One line under the name. */
  about: string;
  art: ImageSourcePropType;
  /** The topic it goes with. Not bought: see migration 299. */
  niche?: string;
}

export const DESIGNS: PageDesign[] = [
  { id: 'spotlight', name: 'Spotlight', about: 'Your photo is a coin that turns into your badge', art: require('../../assets/page-designs/spotlight.webp') },
  { id: 'gallery', name: 'Gallery', about: 'Brands walk through your work on a wall', art: require('../../assets/page-designs/gallery.webp') },
  { id: 'story', name: 'Story', about: 'Plays by itself, tap for the next part', art: require('../../assets/page-designs/story.webp') },
  { id: 'post', name: 'Postcard', about: 'A travel wall with your city on it', art: require('../../assets/page-designs/post.webp') },
  { id: 'night', name: 'Night', about: 'Dark, like a film poster', art: require('../../assets/page-designs/night.webp') },
  { id: 'bento', name: 'Bento', about: 'Bright blocks of colour', art: require('../../assets/page-designs/bento.webp') },
  { id: 'cover', name: 'Cover', about: 'The front page of a magazine', art: require('../../assets/page-designs/cover.webp') },
  { id: 'studio', name: 'Studio', about: 'Clean and simple', art: require('../../assets/page-designs/studio.webp') },
];

const NICHE_ART: Record<NicheDesignKey, ImageSourcePropType> = {
  fashion: require('../../assets/page-designs/fashion.webp'),
  tech: require('../../assets/page-designs/tech.webp'),
  food: require('../../assets/page-designs/food.webp'),
  travel: require('../../assets/page-designs/travel.webp'),
  fitness: require('../../assets/page-designs/fitness.webp'),
  gaming: require('../../assets/page-designs/gaming.webp'),
  finance: require('../../assets/page-designs/finance.webp'),
  lifestyle: require('../../assets/page-designs/lifestyle.webp'),
  education: require('../../assets/page-designs/education.webp'),
  entertainment: require('../../assets/page-designs/entertainment.webp'),
  sports: require('../../assets/page-designs/sports.webp'),
  parenting: require('../../assets/page-designs/parenting.webp'),
  decor: require('../../assets/page-designs/decor.webp'),
  art: require('../../assets/page-designs/art.webp'),
  music: require('../../assets/page-designs/music.webp'),
  comedy: require('../../assets/page-designs/comedy.webp'),
  business: require('../../assets/page-designs/business.webp'),
  environment: require('../../assets/page-designs/environment.webp'),
};

/** One per topic. The server says which are this creator's. */
export const TOPIC_DESIGNS: PageDesign[] = NICHE_DESIGNS.map((d) => ({ id: d.key, name: d.name, about: d.about, niche: d.niche, art: NICHE_ART[d.key] }));

export const designById = (id: string | undefined): PageDesign | null => [...DESIGNS, ...TOPIC_DESIGNS].find((d) => d.id === id) ?? null;
