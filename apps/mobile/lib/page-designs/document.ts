/** A design as one complete HTML page, for the app's preview. */
import { SOCIAL_LOGO_PATHS } from '@influnet/core';
import { nicheDesign, renderDesign } from '@influnet/core/page-designs';
import { CSS, JS, NICHE_CSS, PICTURES } from './runtime';
import { samplePerson } from './sample';
import type { DesignKind, DesignPerson } from '@influnet/core/page-designs';

const LOGOS: Record<string, string> = { instagram: '/instagram-logo.png', youtube: '/youtube-logo.png', facebook: '/facebook-logo.png', x: '/X-logo.png' };
const FONT: Partial<Record<DesignKind, string>> = { cover: '&family=Bodoni+Moda:opsz,wght@6..96,500', bento: '&family=Archivo:wdth,wght@62..125,400..900', post: '&family=Young+Serif' };
const WEB: DesignKind[] = ['spotlight', 'gallery', 'story'];

/** Networks we hold no picture of are drawn from their mark. */
function mark(name: string): string {
  const logo = SOCIAL_LOGO_PATHS[name];
  if (!logo) return '';
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${logo.color}" d="${logo.path}"/></svg>`)}`;
}

/** What a topic design starts from; its own file does the rest. */
const PLAIN = `*{box-sizing:border-box;margin:0;padding:0;scrollbar-width:none}html,body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}body{font:500 15px/1.45 'Plus Jakarta Sans',system-ui,sans-serif;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}button{font:inherit;color:inherit;background:none;border:0}img{-webkit-user-drag:none;pointer-events:none}svg{flex:none;display:block}[hidden]{display:none!important}`;

/** Edge to edge: `--st` is the phone's status bar, so nothing important sits under the clock or our buttons. */
const FIT = `html,body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}img{-webkit-user-drag:none;pointer-events:none}
.nav{padding-top:calc(var(--st) + 14px)}.hero .n1{top:calc(var(--st) + 76px + 1svh)}.pp .hero .nav{top:calc(var(--st) + 14px);padding:0}.t-bento .hero{padding-top:calc(var(--st) + 70px)}.t-post .hero{padding-top:calc(var(--st) + 78px)}.t-post .hero .stamp{top:calc(var(--st) + 66px)}
.st .bar{top:calc(var(--st) + 12px)}.st .hd{top:calc(var(--st) + 26px)}.go{display:none}.ch .dp{flex:none;aspect-ratio:1;height:auto;align-self:center}.medal{width:min(76vw,37svh,460px)}.pool{top:calc(37% + min(38vw,18.5svh,230px) - 14px)}.c-hot:not(.fin) .dp{width:min(58cqw,30cqh)}.c-hot:not(.fin) h1{font-size:min(calc(185cqw/var(--c)),19cqh)}.c-hot:not(.fin) p{font-size:19px;line-height:1.35;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}.word{bottom:158px}.cap{bottom:44px}.stp{margin-top:12px}.stp .five{display:flex}.stp .five img{width:22px;height:22px}.stp b{font-size:22px}`;

/**
 * For a small picture of a page: it draws itself, then everything stops. Eight
 * pages that keep moving would drain a phone. An entrance is jumped to its end, so
 * nobody's name is caught half faded in.
 */
const STOP = `<script>(()=>{const raf=window.requestAnimationFrame.bind(window),st=window.setTimeout.bind(window);let off=false;
window.requestAnimationFrame=(f)=>off?0:raf(f);window.setTimeout=(f,n,...a)=>st((...x)=>{if(!off)f(...x)},n,...a);window.setInterval=()=>0;
['animationend','transitionend'].forEach((e)=>addEventListener(e,(v)=>{if(off)v.stopImmediatePropagation()},true));
st(()=>{off=true;document.getAnimations().forEach((a)=>{try{a.finish()}catch{a.pause()}})},1500)})()</script>`;

export function exampleCreator(): DesignPerson {
  return samplePerson('arjun', (k) => PICTURES[k] ?? '');
}

export function designDocument(kind: DesignKind, person: DesignPerson, { base, top = 0, still = false }: { base: string; top?: number; still?: boolean }): string {
  const niche = nicheDesign(kind);
  const site = WEB.includes(kind);
  const css = niche ? `${PLAIN}${NICHE_CSS._base}${NICHE_CSS[kind]}` : site ? CSS.folio + (kind === 'spotlight' ? '' : CSS[kind]) : CSS.page;
  const js = niche ? [] : kind === 'spotlight' ? [JS.scroll, JS.folio] : kind === 'gallery' ? [JS.scroll, JS.gallery] : kind === 'story' ? [JS.story] : [JS.page];
  const art = { level: (k: string) => `${base}/level-up/${k}.webp`, social: (n: string) => (LOGOS[n] ? `${base}${LOGOS[n]}` : mark(n)), logo: `${base}/influet_logo.png`, object: (k: string) => `${base}/page-designs/${k}.webp` };
  const font = niche ? `&family=${niche.font.replace(/ /g, '+')}${niche.weights === '400' ? '' : `:wght@${niche.weights}`}` : site ? '&family=Archivo:wdth,wght@62..125,400..900' : FONT[kind] ?? '';
  const body = renderDesign(kind, person, art);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800${font}&display=swap">
<style>:root{--st:${Math.round(top)}px${niche ? `;--nf:'${niche.font}'` : ''}}${css}${niche ? `html,body{background:${niche.paper}}` : FIT}${still ? 'html,body{overflow:hidden}' : ''}</style>${still ? STOP : ''}</head><body style="--hot:${person.hot};--dk:${person.dk};--glow:${person.glow}">${body}<script>${js.join('\n')}</script></body></html>`;
}

export interface StillBox { kind: DesignKind; x: number; y: number; w: number; h: number }

/** The phone each small picture is drawn on, before it is made small. */
const PHONE = 390;

/** Several designs as small still pictures on one page: one web view for all of them, not one each. */
export function stillsDocument(boxes: StillBox[], person: DesignPerson, { base, radius }: { base: string; radius: number }): string {
  const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const frames = boxes.map(({ kind, x, y, w, h }) => {
    const k = w / PHONE;
    return `<div style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><iframe title="" tabindex="-1" scrolling="no" style="width:${PHONE}px;height:${Math.ceil(h / k)}px;transform:scale(${k})" srcdoc="${attr(designDocument(kind, person, { base, still: true }))}"></iframe></div>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>
html,body{margin:0;background:transparent;overflow:hidden}div{position:absolute;overflow:hidden;border-radius:${radius}px}iframe{border:0;transform-origin:0 0;pointer-events:none;display:block}
</style></head><body>${frames}</body></html>`;
}
