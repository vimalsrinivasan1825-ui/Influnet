/**
 * A creator's public page in their chosen design, as HTML. Null means "show
 * today's page": no choice, a design the website cannot draw, no profile photo,
 * or anything going wrong. A design can change a page's look, never break it.
 */
import type { PublicLevelUp } from '@influnet/core';
import { NICHE_DESIGN_KEYS, renderDesign, type DesignKind } from '@influnet/core/page-designs';
import { captureException } from '@/lib/observability';
import type { CreatorProfileView } from '@/lib/public-profile/creator-profile';
import { designPerson } from './person';

/** The designs the website draws. The others are not available yet. */
export const LIVE_DESIGNS: readonly DesignKind[] = ['studio', 'cover', 'bento', 'night', 'post', ...NICHE_DESIGN_KEYS];

export interface DesignArt {
  level: (key: string) => string;
  social: (name: string) => string;
  object: (name: string) => string;
  logo: string;
}

export interface DrawOptions {
  art: DesignArt;
  levelUp: PublicLevelUp | null;
  featured?: string[];
  ctaHref: string;
  ctaLabel: string;
  embedded: boolean;
}

export function drawDesign(design: string | null | undefined, view: CreatorProfileView, o: DrawOptions): { design: DesignKind; html: string } | null {
  const kind = LIVE_DESIGNS.find((k) => k === design);
  if (!kind) return null;
  try {
    const person = designPerson(view, { levelUp: o.levelUp, featured: o.featured });
    if (!person.dp) return null;
    // Only somebody who can send a request is asked to. An owner, or a brand
    // already talking to them, gets their own button and no invitation at the foot.
    const asking = o.ctaLabel === 'Send a request';
    const html = renderDesign(kind, person, o.art, {
      live: { href: o.ctaHref, label: asking ? 'Work with me' : o.ctaLabel, end: asking, endLabel: `Work with ${person.first}`, embedded: o.embedded },
    });
    return { design: kind, html };
  } catch (err) {
    captureException(err, { tags: { feature: 'page_designs', step: 'draw', design: kind } });
    return null;
  }
}
