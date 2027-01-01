/** One display font per topic design. None is preloaded, so a page fetches only its own. */
import {
  Anton, Baloo_2, Bangers, Barlow_Condensed, Bebas_Neue, Caveat, Dela_Gothic_One, Geist, Italiana, Jersey_10, Kalam,
  Libre_Caslon_Display, Marcellus, Rokkitt, Rozha_One, Syne, Teko, Zilla_Slab,
} from 'next/font/google';
import type { NicheDesignKey } from '@influnet/core/page-designs';

const fashion = Italiana({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const tech = Geist({ subsets: ['latin'], display: 'swap', preload: false });
const food = Rozha_One({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const travel = Barlow_Condensed({ subsets: ['latin'], weight: ['500', '600', '700'], display: 'swap', preload: false });
const fitness = Anton({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const gaming = Jersey_10({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const finance = Libre_Caslon_Display({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const lifestyle = Caveat({ subsets: ['latin'], display: 'swap', preload: false });
const education = Kalam({ subsets: ['latin'], weight: ['400', '700'], display: 'swap', preload: false });
const entertainment = Bebas_Neue({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const sports = Teko({ subsets: ['latin'], display: 'swap', preload: false });
const parenting = Baloo_2({ subsets: ['latin'], display: 'swap', preload: false });
const decor = Marcellus({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const art = Syne({ subsets: ['latin'], display: 'swap', preload: false });
const music = Dela_Gothic_One({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const comedy = Bangers({ subsets: ['latin'], weight: '400', display: 'swap', preload: false });
const business = Zilla_Slab({ subsets: ['latin'], weight: ['500', '600', '700'], display: 'swap', preload: false });
const environment = Rokkitt({ subsets: ['latin'], display: 'swap', preload: false });

export const NICHE_FONT: Record<NicheDesignKey, string> = {
  fashion: fashion.style.fontFamily, tech: tech.style.fontFamily, food: food.style.fontFamily, travel: travel.style.fontFamily,
  fitness: fitness.style.fontFamily, gaming: gaming.style.fontFamily, finance: finance.style.fontFamily, lifestyle: lifestyle.style.fontFamily,
  education: education.style.fontFamily, entertainment: entertainment.style.fontFamily, sports: sports.style.fontFamily, parenting: parenting.style.fontFamily,
  decor: decor.style.fontFamily, art: art.style.fontFamily, music: music.style.fontFamily, comedy: comedy.style.fontFamily,
  business: business.style.fontFamily, environment: environment.style.fontFamily,
};
