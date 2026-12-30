/** The looks a public page can have, and what each costs in stars. */
import type { ImageSourcePropType } from 'react-native';
import type { DesignKind } from '@influnet/core/page-designs';

export interface PageDesign {
  id: DesignKind;
  name: string;
  /** One line under the name. */
  about: string;
  stars: number;
  art: ImageSourcePropType;
}

export const DESIGNS: PageDesign[] = [
  { id: 'spotlight', name: 'Spotlight', about: 'Your photo is a coin that turns into your badge', stars: 200, art: require('../../assets/page-designs/spotlight.webp') },
  { id: 'gallery', name: 'Gallery', about: 'Brands walk through your work on a wall', stars: 150, art: require('../../assets/page-designs/gallery.webp') },
  { id: 'story', name: 'Story', about: 'Plays by itself, tap for the next part', stars: 100, art: require('../../assets/page-designs/story.webp') },
  { id: 'post', name: 'Postcard', about: 'A travel wall with your city on it', stars: 120, art: require('../../assets/page-designs/post.webp') },
  { id: 'night', name: 'Night', about: 'Dark, like a film poster', stars: 80, art: require('../../assets/page-designs/night.webp') },
  { id: 'bento', name: 'Bento', about: 'Bright blocks of colour', stars: 40, art: require('../../assets/page-designs/bento.webp') },
  { id: 'cover', name: 'Cover', about: 'The front page of a magazine', stars: 0, art: require('../../assets/page-designs/cover.webp') },
  { id: 'studio', name: 'Studio', about: 'Clean and simple', stars: 0, art: require('../../assets/page-designs/studio.webp') },
];

export const designById = (id: string | undefined): PageDesign | null => DESIGNS.find((d) => d.id === id) ?? null;
