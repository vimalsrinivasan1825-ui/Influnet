/** The looks a public page can have. Which are open, and any price, come from the server. */
import type { ImageSourcePropType } from 'react-native';
import type { DesignKind } from '@influnet/core/page-designs';

export interface PageDesign {
  id: DesignKind;
  name: string;
  /** One line under the name. */
  about: string;
  art: ImageSourcePropType;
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

export const designById = (id: string | undefined): PageDesign | null => DESIGNS.find((d) => d.id === id) ?? null;
