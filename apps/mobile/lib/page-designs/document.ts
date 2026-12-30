/** A design as one complete HTML page, for the app's preview. */
import { renderDesign } from './render';
import { CSS, JS, PICTURES } from './runtime';
import { samplePerson } from './sample';
import type { DesignKind, DesignPerson } from './person';

const LOGOS: Record<string, string> = { instagram: '/instagram-logo.png', youtube: '/youtube-logo.png', facebook: '/facebook-logo.png', x: '/X-logo.png' };
const FONT: Partial<Record<DesignKind, string>> = { cover: '&family=Bodoni+Moda:opsz,wght@6..96,500', bento: '&family=Archivo:wdth,wght@62..125,400..900', post: '&family=Young+Serif' };
const WEB: DesignKind[] = ['spotlight', 'gallery', 'story'];

/** Our own bar sits above the preview, so the page does not leave room for a clock. */
const FIT = `html,body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}img{-webkit-user-drag:none;pointer-events:none}
.nav{padding-top:14px}.hero .n1{top:calc(76px + 1svh)}.pp .hero .nav{top:14px;padding:0}.t-bento .hero{padding-top:70px}.t-post .hero{padding-top:78px}.t-post .hero .stamp{top:66px}
.st .bar{top:12px}.st .hd{top:26px}.go{display:none}.ch .dp{flex:none;aspect-ratio:1;height:auto;align-self:center}.medal{width:min(76vw,37svh,460px)}.pool{top:calc(37% + min(38vw,18.5svh,230px) - 14px)}.c-hot:not(.fin) .dp{width:min(58cqw,30cqh)}.c-hot:not(.fin) h1{font-size:min(calc(185cqw/var(--c)),19cqh)}.c-hot:not(.fin) p{font-size:19px;line-height:1.35;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}.word{bottom:158px}.cap{bottom:44px}.stp{margin-top:12px}.stp .five{display:flex}.stp .five img{width:22px;height:22px}.stp b{font-size:22px}`;

/** Who is looking, across the whole page. A picture of it always says whose phone it came from. */
function mark(name: string): string {
  const words = `PREVIEW  @${name}`.replace(/[^\w @.-]/g, '');
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="170"><g transform="rotate(-24 125 85)" font-family="system-ui,sans-serif" font-size="15" font-weight="800" letter-spacing="1"><text x="17" y="91" fill="#000" fill-opacity=".34">${words}</text><text x="16" y="90" fill="#fff" fill-opacity=".62">${words}</text></g></svg>`;
  return `<style>@keyframes wm{to{transform:translate(-250px,-170px)}}.wm{position:fixed;z-index:9999;inset:0 -250px -170px 0;pointer-events:none;opacity:.62;background:url("data:image/svg+xml,${encodeURIComponent(tile)}");animation:wm 24s linear infinite}</style><div class="wm" aria-hidden="true"></div>`;
}

export function exampleCreator(): DesignPerson {
  return samplePerson('arjun', (k) => PICTURES[k] ?? '');
}

export function designDocument(kind: DesignKind, person: DesignPerson, { base, markedFor }: { base: string; markedFor: string | null }): string {
  const site = WEB.includes(kind);
  const css = site ? CSS.folio + (kind === 'spotlight' ? '' : CSS[kind]) : CSS.page;
  const js = kind === 'spotlight' ? [JS.scroll, JS.folio] : kind === 'gallery' ? [JS.scroll, JS.gallery] : kind === 'story' ? [JS.story] : [JS.page];
  const art = { level: (k: string) => `${base}/level-up/${k}.webp`, social: (n: string) => `${base}${LOGOS[n] ?? LOGOS.instagram}`, logo: `${base}/influet_logo.png` };
  const body = renderDesign(kind, person, art);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800${site ? '&family=Archivo:wdth,wght@62..125,400..900' : FONT[kind] ?? ''}&display=swap">
<style>${css}${FIT}</style></head><body style="--hot:${person.hot};--dk:${person.dk};--glow:${person.glow}">${body}${markedFor ? mark(markedFor) : ''}<script>${js.join('\n')}</script></body></html>`;
}
