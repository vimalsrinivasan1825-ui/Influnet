/**
 * One design per topic in `NICHES` (constants.ts). They are not bought: a creator gets
 * the ones for their own topics once Instagram is verified and the profile is filled in
 * (migration 299). The drawing is in niche-render.ts, the looks in
 * docs/design/mobile-v3/niches/<key>.css.
 */
export const NICHE_DESIGN_KEYS = [
  'fashion', 'tech', 'food', 'travel', 'fitness', 'gaming', 'finance', 'lifestyle', 'education',
  'entertainment', 'sports', 'parenting', 'decor', 'art', 'music', 'comedy', 'business', 'environment',
] as const;
export type NicheDesignKey = (typeof NICHE_DESIGN_KEYS)[number];

export interface NicheDesign {
  key: NicheDesignKey;
  /** As written in NICHES. */
  niche: string;
  name: string;
  /** One line under the name. */
  about: string;
  /** The display font, from Google Fonts. Everything else is Plus Jakarta Sans. */
  font: string;
  weights: string;
  /** The app's 3D object for this topic (apps/mobile/assets/art). */
  object: string;
  /** Behind the page, so a slow phone never flashes white. */
  paper: string;
}

export const NICHE_DESIGNS: readonly NicheDesign[] = [
  { key: 'fashion', niche: 'Fashion & Beauty', name: 'Lookbook', about: 'Your work on swing tags, look by look', font: 'Italiana', weights: '400', object: 'makeup', paper: '#DEDDD8' },
  { key: 'tech', niche: 'Tech & Gadgets', name: 'Lock screen', about: 'You on a phone, your numbers as alerts', font: 'Geist', weights: '500;600;700', object: 'tech', paper: '#E3E8EF' },
  { key: 'food', niche: 'Food & Cooking', name: 'Menu', about: 'Served on a plate, with your work as the menu', font: 'Rozha One', weights: '400', object: 'food', paper: '#FFC93C' },
  { key: 'travel', niche: 'Travel', name: 'Boarding pass', about: 'A window seat and a departures board', font: 'Barlow Condensed', weights: '500;600;700', object: 'travel', paper: '#BFDDEC' },
  { key: 'fitness', niche: 'Fitness & Health', name: 'Heavy plate', about: 'Your face on the plate, your numbers on the bar', font: 'Anton', weights: '400', object: 'fitness', paper: '#191B1E' },
  { key: 'gaming', niche: 'Gaming', name: 'Handheld', about: 'A console with you on the screen', font: 'Jersey 10', weights: '400', object: 'gaming', paper: '#0E8F83' },
  { key: 'finance', niche: 'Finance', name: 'Gold bond', about: 'Engraved like a bond, kept like a passbook', font: 'Libre Caslon Display', weights: '400', object: 'finance', paper: '#0D3B31' },
  { key: 'lifestyle', niche: 'Lifestyle', name: 'Fridge door', about: 'Photos, notes and magnets', font: 'Caveat', weights: '600;700', object: 'coffee', paper: '#9CCDBE' },
  { key: 'education', niche: 'Education', name: 'Notebook', about: 'Brown paper cover, name label, ruled pages', font: 'Kalam', weights: '400;700', object: 'education', paper: '#54715F' },
  { key: 'entertainment', niche: 'Entertainment', name: 'Marquee', about: 'Your name in lights outside the cinema', font: 'Bebas Neue', weights: '400', object: 'movie', paper: '#3D0812' },
  { key: 'sports', niche: 'Sports', name: 'Scoreboard', about: 'A player card and the ground scoreboard', font: 'Teko', weights: '500;600;700', object: 'cricket', paper: '#2C8A1E' },
  { key: 'parenting', niche: 'Parenting', name: 'Toy blocks', about: 'Your name in blocks, your growth on the wall', font: 'Baloo 2', weights: '600;700;800', object: 'parenting', paper: '#BFE3FB' },
  { key: 'decor', niche: 'Home Decor', name: 'Paint chips', about: 'Colour cards, framed work and a chest of drawers', font: 'Marcellus', weights: '400', object: 'home', paper: '#8FA79B' },
  { key: 'art', niche: 'Art & Design', name: 'Print shop', about: 'Two inks, printed a little off, on purpose', font: 'Syne', weights: '700;800', object: 'palette', paper: '#FFFFFF' },
  { key: 'music', niche: 'Music', name: 'On vinyl', about: 'A record sleeve with your work as the tracks', font: 'Dela Gothic One', weights: '400', object: 'headphones', paper: '#F4622C' },
  { key: 'comedy', niche: 'Comedy', name: 'Comic strip', about: 'Panels, speech bubbles and a bang', font: 'Bangers', weights: '400', object: 'comedy', paper: '#FFDF1B' },
  { key: 'business', niche: 'Business', name: 'Case files', about: 'A visiting card and folders on a desk', font: 'Zilla Slab', weights: '500;600;700', object: 'briefcase', paper: '#2F4152' },
  { key: 'environment', niche: 'Environment', name: 'Above ground', about: 'You are the sun, and your work is in the soil', font: 'Rokkitt', weights: '600;700;800', object: 'earth', paper: '#2B1B10' },
];

export const nicheDesign = (key: string | null | undefined): NicheDesign | null => NICHE_DESIGNS.find((d) => d.key === key) ?? null;
/** The design for a topic, whatever its capitals. Topics people typed themselves have none. */
export const designForNiche = (niche: string): NicheDesign | null =>
  NICHE_DESIGNS.find((d) => d.niche.toLowerCase() === niche.trim().toLowerCase()) ?? null;
