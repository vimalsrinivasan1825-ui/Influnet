/**
 * Level and badge medals for the public profile.
 *
 * Imported rather than addressed as /level-up/<key>.webp: profiles are also
 * served at influnet.io/<username> by the landing site, which forwards
 * /_next/static to this app but not /level-up or /_next/image. Render these
 * with `unoptimized` for the same reason.
 */
import type { StaticImageData } from 'next/image';
import blaze from '../../../public/level-up/blaze.webp';
import crowd_puller from '../../../public/level-up/crowd_puller.webp';
import debut from '../../../public/level-up/debut.webp';
import everywhere from '../../../public/level-up/everywhere.webp';
import fast_replier from '../../../public/level-up/fast_replier.webp';
import first_collab from '../../../public/level-up/first_collab.webp';
import goat from '../../../public/level-up/goat.webp';
import on_the_radar from '../../../public/level-up/on_the_radar.webp';
import portfolio_pro from '../../../public/level-up/portfolio_pro.webp';
import scroll_stopper from '../../../public/level-up/scroll_stopper.webp';
import superstar from '../../../public/level-up/superstar.webp';
import titan from '../../../public/level-up/titan.webp';
import top_rated from '../../../public/level-up/top_rated.webp';
import trendsetter from '../../../public/level-up/trendsetter.webp';
import verified from '../../../public/level-up/verified.webp';
import vip from '../../../public/level-up/vip.webp';

export const LEVEL_ART: Record<string, StaticImageData> = {
  blaze, crowd_puller, debut, everywhere, fast_replier, first_collab, goat, on_the_radar,
  portfolio_pro, scroll_stopper, superstar, titan, top_rated, trendsetter, verified, vip,
};
