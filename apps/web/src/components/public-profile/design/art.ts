/**
 * Our own pictures for the page designs: small copies, written by
 * scripts/build-page-designs.mjs. Imported rather than addressed by path,
 * because influnet.io forwards /_next/static to this app and not /level-up.
 */
import type { StaticImageData } from 'next/image';
import { SOCIAL_LOGO_PATHS } from '@influnet/core';
import type { DesignArt } from '@/lib/page-designs/draw';

import blaze from './art/blaze.webp';
import crowd_puller from './art/crowd_puller.webp';
import debut from './art/debut.webp';
import everywhere from './art/everywhere.webp';
import facebook from './art/facebook.webp';
import fast_replier from './art/fast_replier.webp';
import first_collab from './art/first_collab.webp';
import goat from './art/goat.webp';
import instagram from './art/instagram.webp';
import logo from './art/logo.webp';
import on_the_radar from './art/on_the_radar.webp';
import portfolio_pro from './art/portfolio_pro.webp';
import scroll_stopper from './art/scroll_stopper.webp';
import star from './art/star.webp';
import superstar from './art/superstar.webp';
import titan from './art/titan.webp';
import top_rated from './art/top_rated.webp';
import trendsetter from './art/trendsetter.webp';
import verified from './art/verified.webp';
import vip from './art/vip.webp';
import x from './art/x.webp';
import youtube from './art/youtube.webp';

const src = (image: StaticImageData | string) => (typeof image === 'string' ? image : image.src);
const LEVELS: Record<string, StaticImageData> = {
  blaze, crowd_puller, debut, everywhere, fast_replier, first_collab, goat, on_the_radar, portfolio_pro, scroll_stopper, star, superstar, titan, top_rated, trendsetter, verified, vip,
};
const SOCIAL: Record<string, StaticImageData> = { instagram, youtube, facebook, x };

/** Networks we hold no picture of are drawn from their mark. */
function mark(name: string): string {
  const logo = SOCIAL_LOGO_PATHS[name];
  if (!logo) return '';
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${logo.color}" d="${logo.path}"/></svg>`)}`;
}

export const DESIGN_ART: DesignArt = {
  level: (key) => (LEVELS[key] ? src(LEVELS[key]) : ''),
  social: (name) => (SOCIAL[name] ? src(SOCIAL[name]) : mark(name)),
  logo: src(logo),
};
