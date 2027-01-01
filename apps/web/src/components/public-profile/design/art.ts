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

// The objects in the topic designs. The app loads the same files by address.
import ball_ob from '../../../../public/page-designs/ball.webp';
import banana_ob from '../../../../public/page-designs/banana.webp';
import block_blue_ob from '../../../../public/page-designs/block_blue.webp';
import block_green_ob from '../../../../public/page-designs/block_green.webp';
import block_red_ob from '../../../../public/page-designs/block_red.webp';
import block_yellow_ob from '../../../../public/page-designs/block_yellow.webp';
import brass_ob from '../../../../public/page-designs/brass.webp';
import brayer_ob from '../../../../public/page-designs/brayer.webp';
import cabin_ob from '../../../../public/page-designs/cabin.webp';
import clip_ob from '../../../../public/page-designs/clip.webp';
import coins_ob from '../../../../public/page-designs/coins.webp';
import frame_ob from '../../../../public/page-designs/frame.webp';
import garnish_ob from '../../../../public/page-designs/garnish.webp';
import handheld_ob from '../../../../public/page-designs/handheld.webp';
import lemon_ob from '../../../../public/page-designs/lemon.webp';
import lipstick_ob from '../../../../public/page-designs/lipstick.webp';
import magnet_ob from '../../../../public/page-designs/magnet.webp';
import marquee_ob from '../../../../public/page-designs/marquee.webp';
import masking_ob from '../../../../public/page-designs/masking.webp';
import mug_ob from '../../../../public/page-designs/mug.webp';
import notebook_ob from '../../../../public/page-designs/notebook.webp';
import pen_ob from '../../../../public/page-designs/pen.webp';
import pin_ob from '../../../../public/page-designs/pin.webp';
import plate_ob from '../../../../public/page-designs/plate.webp';
import soil_ob from '../../../../public/page-designs/soil.webp';
import steel_clip_ob from '../../../../public/page-designs/steel_clip.webp';
import tape_red_ob from '../../../../public/page-designs/tape_red.webp';
import vinyl_ob from '../../../../public/page-designs/vinyl.webp';
import weight_ob from '../../../../public/page-designs/weight.webp';

const src = (image: StaticImageData | string) => (typeof image === 'string' ? image : image.src);
const LEVELS: Record<string, StaticImageData> = {
  blaze, crowd_puller, debut, everywhere, fast_replier, first_collab, goat, on_the_radar, portfolio_pro, scroll_stopper, star, superstar, titan, top_rated, trendsetter, verified, vip,
};
const SOCIAL: Record<string, StaticImageData> = { instagram, youtube, facebook, x };

const OBJECTS: Record<string, StaticImageData> = {
  ball: ball_ob, banana: banana_ob, block_blue: block_blue_ob, block_green: block_green_ob, block_red: block_red_ob, block_yellow: block_yellow_ob, brass: brass_ob, brayer: brayer_ob, cabin: cabin_ob, clip: clip_ob, coins: coins_ob, frame: frame_ob, garnish: garnish_ob, handheld: handheld_ob, lemon: lemon_ob, lipstick: lipstick_ob, magnet: magnet_ob, marquee: marquee_ob, masking: masking_ob, mug: mug_ob, notebook: notebook_ob, pen: pen_ob, pin: pin_ob, plate: plate_ob, soil: soil_ob, steel_clip: steel_clip_ob, tape_red: tape_red_ob, vinyl: vinyl_ob, weight: weight_ob,
};

/** Networks we hold no picture of are drawn from their mark. */
function mark(name: string): string {
  const logo = SOCIAL_LOGO_PATHS[name];
  if (!logo) return '';
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${logo.color}" d="${logo.path}"/></svg>`)}`;
}

export const DESIGN_ART: DesignArt = {
  level: (key) => (LEVELS[key] ? src(LEVELS[key]) : ''),
  social: (name) => (SOCIAL[name] ? src(SOCIAL[name]) : mark(name)),
  object: (name) => (OBJECTS[name] ? src(OBJECTS[name]) : ''),
  logo: src(logo),
};
