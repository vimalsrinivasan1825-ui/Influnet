// @ts-nocheck -- string templates, moved as they are out of the prototype; `renderDesign` below is the typed way in.
/**
 * The designs of a creator's public page, as plain functions that write HTML.
 *
 * One copy for everybody: the public page, the app's preview, and the v3
 * prototype (scripts/prototype-pages.mjs), so what a creator tries is what
 * visitors see. Types are its only imports: the prototype script runs this
 * file directly.
 *
 * Our own pictures are written as markers no person can type, then swapped for the
 * caller's addresses, so nothing a creator writes can turn into one of them.
 * Every word that came from a person is escaped in `renderDesign`, and only there.
 *
 * With `live` set (the public page) buttons and links are real and the tabs work
 * without scripts. Without it (the app's preview, the prototype) they are inert.
 */
import type { DesignPerson, StarDesignKind } from './person';

const P = { mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', out: '<path d="M7 17 17 7M8 7h9v9"/>', pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>', share: '<path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>' };
export const I = (n, s = 20, w = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
export const TICK = (s = 24, c = '#1D7CF2') => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" role="img" aria-label="Verified"><path fill="${c}" d="m12 1.500 2.700 2 3.400-.2 1 3.200 2.800 1.900-1.100 3.200 1.100 3.200-2.800 1.900-1 3.200-3.400-.2-2.700 2-2.700-2-3.400.2-1-3.200-2.800-1.900 1.100-3.200-1.100-3.200 2.800-1.900 1-3.200 3.400.2Z"/><path d="m8 12 2.800 2.800L16 9.500" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const LV = '\u0001lv/', SO = '\u0001so/', OB = '\u0001ob/', LOGO = '\u0001logo';
export const esc = (v) => v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const unesc = (v) => v.replace(/&(amp|lt|gt|quot);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[n]);
/** Whole letters as a reader sees them, so a Tamil or Hindi vowel sign stays on its letter. */
export const letterList = (w) => {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) return Array.from(new Intl.Segmenter().segment(w), (x) => x.segment);
  // Some phones' engines have no segmenter: split plain Latin, and keep anything else whole.
  return /^[\u0000-\u024F]*$/.test(w) ? [...w] : w ? [w] : [];
};
export const initial = (escaped) => esc(letterList(unesc(escaped))[0] ?? '');
export const len = (escaped) => letterList(unesc(escaped)).length;

/** Only web addresses, or a path on our own site. Anything else is no link. */
export const href = (v) => (typeof v === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(v) ? v : '');
const OUT = 'target="_blank" rel="noopener noreferrer nofollow ugc"';
const counted = (h) => (/youtube\.com|youtu\.be/i.test(h) ? 'youtube' : /instagram\.com/i.test(h) ? 'instagram' : 'other');
/** `<a>` when there is somewhere to go on the live page, else the inert element the preview uses. */
export const box = (live, to, cls, inner, { tag = 'div', attrs = '', count } = {}) =>
  live && href(to)
    ? `<a class="${cls}" href="${to}" ${OUT} data-count="${count ?? counted(to)}">${inner}</a>`
    : `<${tag} class="${cls}"${attrs}>${inner}</${tag}>`;

/** A picture, or a tile with the first letter when there is none. `wide`: it will be cut to a wide shape. */
export const pic = (src, name = '', wide = false) => src || `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 360"><path fill="#2A2A33" d="M0 0h300v360H0z"/><circle cx="235" cy="70" r="130" fill="#3A3A46"/><text x="150" y="${wide ? 217 : 205}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="${wide ? 104 : 150}" font-weight="800" fill="#fff">${unesc(initial(name)).replace(/[&<>]/g, '')}</text></svg>`)}`;

const PROOF = { done: ['Done on Influnet', 'y'], yes: ['Confirmed by the brand', 'y'], self: ['Added by', ''] };
export const proof = (p, k) => (k === 'self' ? `Added by ${p.first}` : PROOF[k][0]);
const job = (p, [im, br, t, rs, pf, to], live) => box(live, to, 'job cc', `<img class="im" src="${pic(im, br)}" alt=""${live ? ' loading="lazy" width="353" height="210"' : ''}><div class="tx"><small class="br">${br}</small><h3>${t}</h3>${rs.length ? `<div class="rs">${rs.map(([n, l]) => `<div><b>${n}</b>${l}</div>`).join('')}</div>` : ''}<span class="pf ${PROOF[pf][1]}">${pf === 'self' ? '' : I('check', 15, 2.8)}${proof(p, pf)}</span></div>`, { tag: 'article', attrs: live ? '' : ' data-go="new-page-work"' });
const parts = (p, live) => ({
  proof: p.level || p.ratings || p.badges.length ? `<section aria-label="Level and badges">${p.level ? `<div class="cc proof"><img class="lv" src="${LV}${p.key}" alt=""><div><b>${p.name}</b><small>Level ${p.level}. ${p.range}.</small></div></div>` : ''}${p.ratings ? `<div class="cc proof stp">${five(Math.round(p.score))}<div><b>${p.score}</b><small>${ratingsSay(p)}</small></div></div>` : ''}
${p.badges.length ? `<div class="bdg">${p.badges.map((k) => `<div><img src="${LV}${k}" alt=""><small>${BDG[k][0]}</small></div>`).join('')}</div>` : ''}</section>` : '',
  nums: p.total ? `<section><h2>Numbers</h2><div class="nums"><div class="cc num"><b>${p.short}</b><small>followers in all</small></div>${p.lines.map(([im, l, v]) => `<div class="cc num"><b>${v}</b><small>${im ? `<img src="${SO}${im}" alt="">` : ''}${l}</small></div>`).join('')}</div>${p.asof ? `<p class="asof">Read from the accounts on ${p.asof}.</p>` : ''}</section>` : '',
  work: p.jobs.length ? `<section><h2>Brand work</h2><div class="jobs">${p.jobs.map((j) => job(p, j, live)).join('')}</div></section>` : '',
  reels: p.reels.length ? `<section><h2>Reels and videos</h2><div class="reels">${p.reels.map(([i, v, to]) => box(live, to, 'reel', `<img src="${i}" alt="${live ? 'Post' : ''}"${live ? ' loading="lazy" width="148" height="236"' : ''}>${v ? `<span>${I('eye', 13)}${v.replace(' views', '')}</span>` : ''}`)).join('')}</div></section>` : '',
  aud: p.ages?.length ? `<section><h2>Who watches</h2><div class="cc aud">${p.ages.map(([l, n]) => `<div><span>${l}</span><i style="--w:${n}%"></i><em>${n}%</em></div>`).join('')}${p.places ? `<p class="asof" style="margin:4px 0 0">Mostly from ${p.places}.</p>` : ''}</div></section>` : '',
  quote: p.quote ? `<section><h2>What people say</h2><div class="cc qt"><blockquote>${p.quote}</blockquote><div class="by"><img src="${pic(p.by[0], p.by[1])}" alt=""><p>${p.by[1]}<small>${p.by[2]}</small></p></div></div></section>` : '',
  rates: p.rates.length ? `<section><h2>Rates</h2><div class="cc rate">${p.rates.map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div></section>` : '',
  end: live && (live.embedded || !live.end) ? '' : `<section class="end"><h2>Have something to launch?</h2><p>Tell ${p.first} what it is and when you need it.</p>${live ? `<a class="go2" href="${href(live.href)}"><b>${live.endLabel}</b></a>` : `<button data-go="b-request-new"><b>Work with ${p.first}</b></button>`}</section>`,
});
const lkText = (b, s) => `<div><b>${b}</b><small>${s}</small></div>`;
const lkRow = ([im, b, s, , to], live) => box(live, to, 'lk cc row1', `${im ? `<img class="im" src="${im}" alt=""${live ? ' loading="lazy" width="92" height="92"' : ''}>` : ''}<div class="tx">${lkText(b, s)}${I('out', 18)}</div>`, { count: 'website' });
const socialRow = (p, live) => {
  const list = live ? p.socials.filter((s) => href(p.socialLinks?.[s])) : p.socials;
  return list.length ? `<div class="soc">${list.map((s) => {
    const im = `<img src="${SO}${s}" alt="${s}">`;
    return live ? `<a href="${p.socialLinks[s]}" ${OUT} data-count="${counted(p.socialLinks[s])}">${im}</a>` : `<span>${im}</span>`;
  }).join('')}</div>` : '';
};
/** Big card, two halves, rows: the same order the creator gave. */
const pageLinks = (p, live) => {
  const big = p.links.filter((l) => l[3] === 1), half = p.links.filter((l) => !l[3] && l[0]), rows = p.links.filter((l) => l[3] === 2 || (!l[3] && !l[0]));
  const lazy = live ? ' loading="lazy"' : '';
  return `<section style="margin-top:22px"><div class="lks">${big.map(([im, b, s, , to]) => box(live, to, 'lk cc top', `<img class="im" src="${pic(im, b)}" alt=""${lazy}><div class="tx">${lkText(b, s)}${I('out', 18)}</div>`, { count: 'website' })).join('')}
${half.length ? `<div class="pair">${half.map(([im, b, s, , to]) => box(live, to, 'lk cc', `<img class="im" src="${im}" alt=""${lazy}><div class="tx">${lkText(b, s)}</div>`, { count: 'website' })).join('')}</div>` : ''}${rows.map((l) => lkRow(l, live)).join('')}
</div>${socialRow(p, live)}</section>`;
};
const odo = (v) => `<span class="odo" role="img" aria-label="${v}">${[...v].map((ch, k) => (/\d/.test(ch) ? `<i style="--to:${+ch + 10};--k:${k}">${Array.from({ length: 20 }, (_, n) => `<u>${n % 10}</u>`).join('')}</i>` : `<span>${ch}</span>`)).join('')}</span>`;
const letters = (w, from = 0) => `<span>${letterList(unesc(w)).map((l, i) => `<i style="--i:${i + from}">${esc(l)}</i>`).join('')}</span>`;
export const BDG = {
  verified: ['Verified creator', 'Proved that this Instagram belongs to them.', '#2563EB'],
  top_rated: ['Top rated', 'People they worked with rate 4.5 or more.', '#7C3AED'],
  fast_replier: ['Fast replier', 'Usually answers a brand within the hour.', '#D99A06'],
  everywhere: ['Everywhere', 'Three or more accounts, all proven.', '#0F9F6E'],
  portfolio_pro: ['Portfolio pro', 'Five or more pieces of work to look at.', '#E8683F'],
  first_collab: ['First collab', 'Finished a project with a brand on Influnet.', '#D65A7A'],
};
export const five = (n) => `<span class="five" role="img" aria-label="${n} out of 5 stars">${Array.from({ length: 5 }, (_, i) => `<img class="${i < n ? '' : 'no'}" src="${LV}star" alt="">`).join('')}</span>`;
// Ratings are counted, not brands: one brand can rate twice, and creators can rate each other.
export const ratingsSay = (p) => (p.ratings === 1 ? '1 rating' : `${p.ratings} ratings`);
const starLine = (p) => !p.ratings ? '' : `<span class="sl"><img src="${LV}star" alt=""><b>${p.score}</b>${ratingsSay(p)}</span>`;
const who = (p) => (p.dp ? `<img src="${p.dp}" alt="">` : `<em class="d">${initial(p.first)}</em>`);
const rating = (p) => !p.ratings ? '' : `<section class="rate" aria-label="${p.score} out of 5, ${ratingsSay(p)}"><div class="wrap"><div class="sts" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<div style="--f:${Math.round(Math.min(1, Math.max(0, p.score - i)) * 100)}%"><img src="${LV}star" alt=""><span><img src="${LV}star" alt=""></span></div>`).join('')}</div>
<div class="sc d">${odo(p.score)}</div><p class="lead">${p.ratings === 1 ? `From ${p.first}'s first rating` : `Average of ${p.ratings} ratings`}</p>
${p.bars.length ? `<div class="bars">${p.bars.map(([l, n]) => `<div><span>${l}</span><i><u style="--w:${n / p.ratings}"></u></i><b>${n}</b></div>`).join('')}</div>` : ''}</div>
${p.said.length ? `<div class="revs">${p.said.map(([im, br, n, t]) => `<article>${five(n)}<p>${t}</p><div><img src="${pic(im, br)}" alt=""><b>${br}</b></div></article>`).join('')}</div>` : ''}</section>`;
const lnk = ([im, b, s, w]) => `<button class="lk ${['', 'w', 'r'][w ?? 0]}" data-up>${im ? `<span class="p"><img src="${im}" alt=""></span>` : ''}<span class="t"><b>${b}</b><small>${s}</small></span>${w === 2 ? I('out', 18) : ''}</button>`;
const tree = (p) => `<div class="tr"><div class="dp" data-up>${who(p)}</div><h2 data-up>@${p.at}</h2><div class="soc" data-up>${p.socials.map((s) => `<button aria-label="${s}"><img src="${SO}${s}" alt=""></button>`).join('')}</div><div class="lg">${p.links.map(lnk).join('')}</div></div>`;
const treePage = (p) => `<main class="own"><div class="top"><div class="dp">${who(p)}</div><h1>${p.first} ${p.last}</h1><p>${p.line}</p>${starLine(p)}</div><div class="wrap">${tree(p)}<button class="btn see" data-go="new-folio"><b>See my work with brands</b></button><div class="by2"><img src="${LOGO}" alt="">influnet.io/${p.at}/links</div></div></main>`;

/* Idea two: a gallery you walk through sideways. */
const gallery = (p) => {
  const md = `${LV}${p.key}`;
  const spin = `<div class="coin3">${Array.from({ length: 9 }, (_, i) => `<img class="${i === 0 || i === 8 ? '' : 'e'}" src="${md}" alt="" style="transform:translateZ(${(i - 4) * 2.4}px)">`).join('')}</div>`;
  return `<section class="walk"><div class="room"><div class="wall"></div><div class="floor"></div><div class="track">
<div class="it intro"><h1 class="d" style="--c:${Math.max(len(p.first), len(p.last))}"><span>${p.first}</span><span>${p.last}</span></h1><p>${p.line}</p>${starLine(p)}<small class="hint">Scroll to walk in</small></div>
<div class="it"><div class="lampn"></div><div class="fr big">${who(p)}</div><div class="lab"><b>${p.first} ${p.last}</b><small>influnet.io/${p.at}</small></div></div>
<div class="it ped"><div class="cone"></div>${spin}<div class="plinth"><b class="d">${p.name}</b>${p.level ? `<small>Level ${p.level} of 10</small>` : ''}</div></div>
${p.badges.length ? `<div class="it shelf"><div class="rowb">${p.badges.map((k) => `<div><img src="${LV}${k}" alt=""><small>${BDG[k][0]}</small></div>`).join('')}</div></div>` : ''}
${p.total ? `<div class="it num"><b class="d">${p.short}</b><p>${p.totalSay}</p><div class="mini">${p.lines.map(([im, l, v]) => `<span>${im ? `<img src="${SO}${im}" alt="">` : ''}<b>${v}</b><small>${l}</small></span>`).join('')}</div></div>` : ''}
${p.ratings ? `<div class="it hang"><div class="str">${[0, 1, 2, 3, 4].map((i) => `<div style="--h:${[9, 17, 5, 14, 8][i]}svh;--d:${i * -0.7}s"><img src="${LV}star" alt=""></div>`).join('')}</div><b class="d">${p.score}</b><p>${ratingsSay(p)}</p></div>` : ''}
${p.jobs.map(([im, br, t, rs], i) => `<div class="it" data-go="new-page-work"><div class="lampn"></div><div class="fr ${['tall', 'sq', 'big', 'sq'][i % 4]}"><img src="${pic(im, br)}" alt=""></div><div class="lab"><b>${br}</b><small>${t}</small><small class="r">${rs.map(([v, l]) => `<b>${v}</b> ${l}`).join('  ')}</small></div></div>${p.quote && i === Math.min(1, p.jobs.length - 1) ? `<div class="it quo"><blockquote>${p.quote}</blockquote>${five(p.by[3] ?? 5)}<p>${p.by[1]}</p></div>` : ''}`).join('')}
${p.links.length ? `<div class="it board"><h2>Take a link</h2><div>${p.links.slice(0, 6).map(([im, b]) => `<button>${im ? `<img src="${im}" alt="">` : ''}<b>${b}</b></button>`).join('')}</div></div>` : ''}
<div class="it door"><div class="arch"><h2>Come and work with ${p.first}</h2><button class="btn" data-go="b-request-new"><b>Send a request</b></button></div></div>
</div><div class="steps"><i></i></div></div></section>`;
};

/* Idea three: chapters that play like Instagram stories. */
const story = (p) => {
  const ch = [
    `<section class="ch c-hot"><h1 class="d" style="--c:${Math.max(len(p.first), len(p.last))}"><span>${p.first}</span><span>${p.last}</span></h1><div class="dp">${who(p)}</div><p class="big">${p.line}</p></section>`,
    `<section class="ch c-dk"><div class="glw"></div><img class="md" src="${LV}${p.key}" alt=""><b class="d nm" style="--c:${len(p.name)}">${p.name}</b><p class="big">${p.cap}</p></section>`,
    p.total && `<section class="ch c-lt"><b class="d nm" style="--c:${len(p.short)}">${p.short}</b><p class="big">${p.totalSay}</p><div class="ls">${p.lines.map(([im, l, v]) => `<div><span>${im ? `<img src="${SO}${im}" alt="">` : ''}${l}</span><b>${v}</b></div>`).join('')}</div></section>`,
    p.quote && `<section class="ch c-st"><div class="bs"><img src="${LV}star" alt=""><b class="d">${p.score}</b></div><p class="big">${p.quote}</p><small>${p.by[1]}${p.ratings > 1 ? `, one of ${p.ratings} ratings` : ''}</small></section>`,
    p.badges.length && `<section class="ch c-dk bd"><h2>${p.badges.length === 1 ? 'One badge, earned' : `${p.badges.length} badges, all earned`}</h2><div>${p.badges.map((k, i) => `<span style="--i:${i}"><img src="${LV}${k}" alt="">${BDG[k][0]}</span>`).join('')}</div></section>`,
    ...p.jobs.map(([im, br, t, rs]) => `<section class="ch c-im"><img src="${pic(im, br)}" alt=""><div><small>${br}</small><h2>${t}</h2><div class="rs">${rs.map(([v, l]) => `<span><b>${v}</b>${l}</span>`).join('')}</div></div></section>`),
    p.links.length && `<section class="ch c-lt lkc" data-long><h2>Links</h2><div class="lg">${p.links.map((l) => lnk([l[0], l[1], l[2], 2]).replace(' data-up', '')).join('')}</div></section>`,
    `<section class="ch c-hot fin" data-last><h2>Work with ${p.first}</h2>${p.rates.length ? `<div class="ls">${p.rates.map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div>` : ''}<button class="btn" data-go="b-request-new"><b>Send a request</b></button></section>`,
  ].filter(Boolean);
  return `<div class="amb"></div><main class="st"><div class="bar">${ch.map(() => '<i><u></u></i>').join('')}</div><div class="hd"><span class="dp">${who(p)}</span><b>${p.at}</b><button aria-label="Pause" class="pz"><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path class="pa" d="M6 4h4v16H6zM14 4h4v16h-4z"/><path class="pl" d="M7 4l13 8-13 8z"/></svg></button></div>${ch.join('')}</main>`;
};
const folio = (p) => {
  const md = `${LV}${p.key}`;
  const coin = `${p.cutout ? '' : `<div class="face">${Array.from({ length: 7 }, (_, i) => `<i style="transform:translateZ(${(i - 3) * 3}px)"></i>`).join('')}${['translateZ(10px)', 'rotateY(180deg) translateZ(10px)'].map((t) => `<span style="transform:${t}">${p.dp ? `<img src="${p.dp}" alt="">` : `<em class="d">${initial(p.first)}</em>`}</span>`).join('')}</div>`}<div class="lvl">${Array.from({ length: 9 }, (_, i) => `<img class="${i === 0 || i === 8 ? '' : 'e'}" src="${md}" alt="" style="transform:translateZ(${(i - 4) * 2.6}px)">`).join('')}<div class="sheen" style="--m:url(${md});transform:translateZ(11.500px)"></div></div>`;
  const names = `<h1 aria-label="${p.first} ${p.last}"><span class="n1 d" data-fit="half" style="display:block">${letters(p.first)}</span><span class="n2 d" data-fit="half" style="display:block">${letters(p.last, 4)}</span></h1>`;
  const say = `<div class="say"><div>${starLine(p)}<p>${p.line}</p></div><button class="btn" data-go="b-request-new"><b>Work with me</b></button></div>`;
  
  return `<nav class="nav"><span class="mk"><img src="${LOGO}" alt=""><b>Influnet</b></span><span class="rt2">${p.links.length ? '<button class="mk lkn" data-to=".links"><b>Links</b></button>' : ''}<button class="sh" aria-label="Share">${I('share')}</button></span></nav>
${p.cutout ? `<section class="hero"><div class="pin">${names}<div class="man"><img src="${p.cut}" alt=""></div><div class="fade"></div>${say}<div class="down"></div></div></section>` : ''}
<section class="stage${p.cutout ? '' : ' joined'}" aria-label="${p.level ? `Level ${p.level} of 10, ` : ''}${p.name}"><div class="pin"><div class="beam"></div><div class="rays"></div><div class="halo"></div><div class="word d" data-fit="word" aria-hidden="true"><span>${p.name}</span></div><div class="pool"></div>
${p.cutout ? '' : `<div class="hero front">${names}<div class="fade"></div>${say}</div>`}
<div class="medal"><div class="coin">${coin}</div></div>
<canvas class="motes"></canvas><div class="cap"><b>${p.cap}</b>${p.level ? `<p>Level ${p.level} of 10. ${p.range}.</p>` : ''}<div class="pips">${Array.from({ length: 10 }, (_, i) => `<i class="${i < p.level ? 'on' : ''}"></i>`).join('')}</div></div></div></section>
${p.badges.length ? `<section class="wheel" style="--n:${p.badges.length}"><div class="pin"><h2>${p.badges.length === 6 ? 'All six badges, earned' : `${['', 'One badge', 'Two badges', 'Three badges', 'Four badges', 'Five badges'][p.badges.length]}, earned`}</h2><div class="orb">${p.badges.map((k) => `<div data-tone="${BDG[k][2]}"><img src="${LV}${k}" alt=""></div>`).join('')}</div><div class="tell">${p.badges.map((k) => `<div><b>${BDG[k][0]}</b><p>${BDG[k][1]}</p></div>`).join('')}</div></div></section>` : ''}
${p.total ? `<section class="count"><span class="huge d" data-fit="num">${odo(p.total)}</span><p class="lead">${p.totalSay}</p><div class="wrap"><div class="lines">${p.lines.map(([im, l, v]) => `<div class="ln"><span>${im ? `<img src="${SO}${im}" alt="">` : ''}${l}</span><span class="v">${odo(v)}</span></div>`).join('')}</div>${p.asof ? `<small>Read from the accounts on ${p.asof}.</small>` : ''}</div></section>` : ''}
${rating(p)}
${p.jobs.length ? `<section class="brands" data-light aria-label="Brands"><div>${[0, 1].map((n) => Array.from({ length: p.jobs.length < 3 ? 3 : 1 }, () => p.jobs.map((j) => `<span${n ? ' aria-hidden="true"' : ''}><img src="${pic(j[0], j[1])}" alt="">${j[1]}</span>`).join('')).join('')).join('')}</div></section>` : ''}
${p.jobs.length ? `<section class="work" data-light><div class="wrap"><h2 data-up>Work with brands</h2></div>${p.jobs.map(([im, br, t, rs, pf]) => `<article class="case" data-light><div class="in" data-go="new-page-work"><div class="im"><img src="${pic(im, br)}" alt=""></div><div class="tx"><p>${br}</p><h3>${t}</h3><div class="rs">${rs.map(([v, l]) => `<div>${odo(v)}${l}</div>`).join('')}</div><span class="ok ${pf === 'self' ? 'me' : ''}">${pf === 'self' ? '' : I('check', 15, 2.8)}${proof(p, pf)}</span></div></div></article>`).join('')}</section>` : ''}
${p.reels.length ? `<section class="reels" data-light><div class="wrap"><h2 data-up>Watched the most</h2></div><div class="fan">${p.reels.map(([im, v]) => `<div><img src="${im}" alt="">${v ? `<b>${v}</b>` : ''}</div>`).join('')}</div></section>` : ''}
${p.quote ? `<section class="said"><div class="wrap"><blockquote>${p.quote.split(' ').map((w) => `<span>${w}</span>`).join(' ')}</blockquote><div class="by" data-up><img src="${pic(p.by[0], p.by[1])}" alt=""><p>${p.by[1]}${five(p.by[3] ?? 5)}</p></div></div></section>` : ''}
${p.links.length ? `<section class="links" data-light><div class="wrap">${tree(p)}</div></section>` : ''}
<section class="end"><div class="wrap">${p.rates.length ? `<h2 data-up>Rates</h2><div class="rt">${p.rates.map(([l, v]) => `<div data-up><span>${l}</span><b>${v}</b></div>`).join('')}</div>` : ''}<div class="bye"><h2 data-up>Have something to launch?</h2><button class="btn" data-go="b-request-new"><b>Work with ${p.first}</b></button></div></div><div class="bye"><span class="big d" data-fit="word" aria-hidden="true"><span>${p.first}</span></span><div class="by2"><img src="${LOGO}" alt="">influnet.io/${p.at}</div></div></section>
<div class="go"><button class="btn" data-go="b-request-new"><b>Work with ${p.first}</b></button></div>`;
};
/** Under the request button, in the page's own colours. Inside the app too. */
export const mailLink = (p, live) => (live && p.email ? `<a href="mailto:${p.email}" style="display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;margin-top:8px;color:inherit;font-weight:700;overflow-wrap:anywhere">${I('mail', 18)}<span>${p.email}</span></a>` : '');

/* The five page designs: one set of parts, five looks (pages.css). One drawing: CSS arranges it for a laptop. */
const page = (t, p, { tab = 'work' } = {}, live) => {
  const S = parts(p, live);
  const nav = live?.embedded ? '' : `<div class="nav"><div class="mk"><img src="${LOGO}" alt=""><b>Influnet</b></div><button class="ib" aria-label="Share"${live ? ' data-share hidden' : ''}>${I('share')}</button></div>`;
  const cta = !live ? `<div class="cta"><button class="p" data-go="b-request-new"><b>Work with me</b></button><button class="s"><b>Media kit</b></button></div>`
    : live.embedded ? '' : `<div class="cta one"><a class="p" href="${href(live.href)}"><b>${live.label}</b></a></div>`;
  const mail = mailLink(p, live);
  const hero = `<header class="hero">${nav}<div class="fw"${p.city ? ` data-city="${p.city}"` : ''}><img class="face" src="${(t === 'cover' || t === 'night' ? p.tall : t === 'bento' ? p.cut : p.big) || p.big || pic(p.dp, p.first)}" alt="${live ? `${p.first} ${p.last}` : ''}"${live ? ' width="393" height="430" fetchpriority="high"' : ''}></div><div class="sd"></div>
${t === 'post' ? `<svg class="stamp" viewBox="0 0 92 108" aria-hidden="true"><path fill="#FFFCF5" d="M0 0h92v108H0z"/><path fill="none" stroke="#EFE4D2" stroke-width="7" stroke-linecap="round" stroke-dasharray="0 11.500" d="M0 0h92v108H0z"/><path fill="#2F6B7A" d="M10 10h72v88H10z"/><circle cx="60" cy="34" r="11" fill="#F2B84B"/><path fill="#B23A1E" d="m10 78 22-30 16 20 12-13 22 27v16H10z"/><path fill="#2B211A" d="m10 88 26-14 22 12 24-9v21H10z"/></svg>` : ''}
<div class="who"><h1><span>${p.first} </span><span class="ln">${p.last} ${p.verified || p.badges.includes('verified') ? TICK() : ''}</span></h1>${p.line ? `<p class="line">${p.line}</p>` : ''}<div class="meta">${p.city ? `<span>${I('pin', 16)}${p.city}</span>` : ''}${p.reply ? `<span>${I('clock', 16)}Replies ${p.reply}</span>` : ''}</div>${cta}${mail}</div></header>`;
  // On the public page both parts show until the script starts, so nothing needs scripts to be read.
  const off = (name) => (!live && tab !== name ? ' hidden' : '');
  const tabs = !p.links.length ? '' : `<div class="tabs" data-tabs role="tablist"${live ? ' hidden' : ''}><button data-tab="work" role="tab" class="${tab === 'work' ? 'on' : ''}">Work</button><button data-tab="links" role="tab" class="${tab === 'links' ? 'on' : ''}">Links</button></div>`;
  // With no links of their own there is no Links tab, so their accounts sit with the work.
  const accounts = live && !p.links.length ? socialRow(p, live) : '';
  const body = `<div data-pane="work"${off('work')}>${S.proof}${S.nums}${S.work}${S.reels}${S.aud}${S.quote}${S.rates}${accounts}${S.end}</div><div data-pane="links"${off('links')}>${p.links.length ? pageLinks(p, live) : ''}</div><div class="mkf"><img src="${LOGO}" alt=""><span>influnet.io/${p.at}</span></div>`;
  return `<div class="scroll"${tab === 'links' ? ' data-top="640"' : ''}><div class="pp t-${t}"><div class="left">${hero}</div><div class="right">${tabs}${body}</div></div></div>`;
};

export const safe = (v) => (typeof v === 'string' ? esc(v)
  : Array.isArray(v) ? v.map(safe) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, safe(x)])) : v);

/** Where buttons go on the public page. */
export interface LivePage {
  /** The request button: its address and words. */
  href: string;
  label: string;
  /** The "Have something to launch?" block at the foot, and its button's words. */
  end: boolean;
  endLabel: string;
  /** Inside the app: no top bar and no request buttons. */
  embedded?: boolean;
}

/** Where our own pictures are. `object` is only needed by the topic designs. */
export interface DesignPictures { level: (key: string) => string; social: (name: string) => string; logo: string; object?: (name: string) => string }

/** Swaps the markers for the caller's addresses. */
export const paint = (html: string, art: DesignPictures): string =>
  html.replace(/\u0001lv\/(\w+)/g, (_, k) => art.level(k)).replace(/\u0001so\/(\w+)/g, (_, k) => art.social(k)).replace(/\u0001ob\/(\w+)/g, (_, k) => art.object?.(k) ?? '').replace(/\u0001logo/g, () => art.logo);

/** Everything inside <body>, for the general designs. */
export function renderDesign(kind: StarDesignKind | 'links' | 'cut', person: DesignPerson, art: DesignPictures, opts: { tab?: 'work' | 'links'; live?: LivePage } = {}): string {
  const p = safe(person);
  return paint(kind === 'spotlight' ? folio(p) : kind === 'cut' ? folio({ ...p, cutout: true }) : kind === 'gallery' ? gallery(p) : kind === 'story' ? story(p) : kind === 'links' ? treePage(p) : page(kind, p, opts, opts.live && safe(opts.live)), art);
}
