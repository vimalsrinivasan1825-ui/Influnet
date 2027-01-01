/** Public page designs. Imported as `@influnet/core/page-designs`, so other screens do not load it. */
import { nicheDesign } from './niches';
import { renderNiche } from './niche-render';
import { renderDesign as renderStar, type DesignPictures, type LivePage } from './render';
import type { DesignKind, DesignPerson, StarDesignKind } from './person';

export { DESIGN_KEYS, STAR_DESIGN_KEYS, type DesignKind, type DesignPerson } from './person';
export { NICHE_DESIGNS, NICHE_DESIGN_KEYS, designForNiche, nicheDesign, type NicheDesign, type NicheDesignKey } from './niches';
export type { DesignPictures, LivePage } from './render';

/** Everything inside <body>. `art` says where our own pictures are. */
export function renderDesign(kind: DesignKind | 'links' | 'cut', person: DesignPerson, art: DesignPictures, opts: { tab?: 'work' | 'links'; live?: LivePage } = {}): string {
  const topic = nicheDesign(kind);
  return topic ? renderNiche(topic, person, art, opts.live) : renderStar(kind as StarDesignKind | 'links' | 'cut', person, art, opts);
}
