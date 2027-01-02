// @ts-nocheck -- string templates like render.ts; `renderNiche` below is the typed way in.
/**
 * The topic designs (niches.ts). Each topic writes its own top and its own way of
 * showing numbers, work, prices and reviews; the looks are in
 * docs/design/mobile-v3/niches/<key>.css.
 *
 * Same rules as render.ts: words are escaped once by `safe()`, our pictures are
 * markers swapped by `paint()`, and a part with nothing to say is left out.
 */
import { BDG, I, LOGO, LV, OB, SO, TICK, box, esc, five, href, initial, len, letterList, mailLink, paint, pic, proof, ratingsSay, safe, unesc, type DesignPictures, type LivePage } from './render';
import type { NicheDesign } from './niches';
import { NAME_WIDTHS } from './niche-widths';
import type { DesignPerson } from './person';

const LATIN = /^[\u0000-\u024F\u2000-\u206F]*$/;
/** Room a word needs. Indian scripts fall back to the phone's own, wider letters. */
const room = (w) => Math.max(1, Math.round(len(w) * (LATIN.test(unesc(w)) ? 1 : 1.9)));
/**
 * Room a name needs in this design's own letters: an M can be five times an i, so counting
 * letters cut "Mohammed" off. `wide` is a row of NAME_WIDTHS, a letter each for A-Z then a-z.
 */
const wordRoom = (wide, w) => (!LATIN.test(unesc(w)) ? room(w) : [...unesc(w).normalize('NFD').replace(/\p{M}/gu, '')].reduce((sum, ch) => {
  const at = /[A-Z]/.test(ch) ? ch.charCodeAt(0) - 65 : /[a-z]/.test(ch) ? ch.charCodeAt(0) - 71 : -1;
  return sum + (at >= 0 ? (wide.charCodeAt(at) - 35) / 20 : ch === ' ' ? 0.5 : 1);
}, 0));
const ob = (name, cls = '') => `<img class="ob ${cls || name}" src="${OB}${name}" alt="" aria-hidden="true">`;
const lazy = (live) => (live ? ' loading="lazy"' : '');
const sec = (k, title, inner) => (inner ? `<section class="s s-${k}">${title ? `<h2>${title}</h2>` : ''}${inner}</section>` : '');

const full = (p) => [p.first, p.last].filter(Boolean).join(' ');
const face = (p, live, cls = 'dp') => `<img class="${cls}" src="${p.big || pic(p.dp, p.first)}" alt="${live ? full(p) : ''}"${live ? ' width="400" height="400" fetchpriority="high"' : ''}>`;
const tick = (p, s = 22) => (p.verified || p.badges.includes('verified') ? TICK(s) : '');
/** `--c` is the wider of the two words and `--n` both together, so a name is always set as large as it fits. */
const name = (p, s) => {
  const mark = tick(p, s), extra = mark ? 1.2 : 0;
  const first = wordRoom(p.wide, p.first) + (p.last ? 0 : extra), last = p.last ? wordRoom(p.wide, p.last) + extra : 0;
  const put = (n) => Math.max(1, n).toFixed(2);
  return `<h1 style="--c:${put(Math.max(first, last))};--n:${put(first + last + (last ? 0.5 : 0))}"><span>${p.first}${p.last ? ' ' : mark}</span>${p.last ? `<span>${p.last}${mark}</span>` : ''}</h1>`;
};
const line = (p) => (p.line ? `<p class="line">${p.line}</p>` : '');
const meta = (p) => (p.city || p.reply ? `<div class="meta">${p.city ? `<span>${I('pin', 15)}${p.city}</span>` : ''}${p.reply ? `<span>${I('clock', 15)}Replies ${p.reply}</span>` : ''}</div>` : '');
const nav = (live) => (live?.embedded ? '<div class="nv gone"></div>' : `<div class="nv"><span class="mk"><img src="${LOGO}" alt=""><b>Influnet</b></span><button class="ib" aria-label="Share"${live ? ' data-share hidden' : ''}>${I('share', 19)}</button></div>`);
const cta = (live) => (!live ? '<div class="cta"><button class="go1"><b>Work with me</b></button></div>' : live.embedded ? '' : `<div class="cta"><a class="go1" href="${href(live.href)}"><b>${live.label}</b></a></div>`);

/** Followers first, then each account. One account alone is not said twice. */
const figures = (p) => {
  const accounts = p.lines.filter(([im]) => im).length;
  return [...(p.total && accounts !== 1 ? [['', 'followers in all', p.short]] : []), ...p.lines.map(([im, l, v]) => [im, l, v])];
};
const logo = (im) => (im ? `<img src="${SO}${im}" alt="">` : '');
const asof = (p) => (p.total && p.asof ? `<p class="asof">Read from the accounts on ${p.asof}.</p>` : '');
const nums = (p, title = '', wrap = (x) => x) => {
  const all = figures(p);
  return sec('nums', title, all.length ? `<div class="nums k${Math.min(all.length, 5)}">${all.map(([im, l, v], i) => wrap(`<div class="num" style="--i:${i};--c:${room(v)}"><b>${v}</b><small>${logo(im)}${l}</small></div>`, i)).join('')}</div>${asof(p)}` : '');
};
const results = (rs) => (rs.length ? `<div class="rs">${rs.map(([n, l]) => `<span><b>${n}</b> ${l}</span>`).join('')}</div>` : '');
const proved = (p, k) => `<span class="pf ${k === 'self' ? '' : 'y'}">${k === 'self' ? '' : I('check', 14, 3)}${proof(p, k)}</span>`;
const work = (p, live, title, { pre = () => '', post = () => '' } = {}) => sec('work', title, p.jobs.length ? `<div class="jobs">${p.jobs.map((j, i) => {
  const [im, br, t, rs, pf, to] = j;
  return box(live, to, 'job', `${pre(i, j)}<div class="im"><img src="${pic(im, br, true)}" alt=""${lazy(live)}></div><div class="tx"><small class="br">${br}</small><h3>${t}</h3>${results(rs)}${proved(p, pf)}</div>${post(i, j)}`, { tag: 'article', attrs: ` style="--i:${i}"` }).replace('<a class="job"', `<a style="--i:${i}" class="job"`);
}).join('')}</div>` : '');
const reels = (p, live, title = 'Reels and videos', extra = () => '') => sec('reels', title, p.reels.length ? `<div class="reels">${p.reels.map(([i, v, to], n) => box(live, to, 'reel', `<img src="${i}" alt="${live ? 'Post' : ''}"${lazy(live)}>${extra(n)}${v ? `<span>${I('eye', 13)}${v.replace(' views', '')}</span>` : ''}`)).join('')}</div>` : '');
const watch = (p, title = 'Who watches') => sec('aud', title, p.ages?.length ? `<div class="aud">${p.ages.map(([l, n]) => `<div><span>${l}</span><i style="--w:${Number(n) || 0}%"></i><em>${n}%</em></div>`).join('')}</div>${p.places ? `<p class="asof">Mostly from ${p.places}.</p>` : ''}` : '');
const said = (p, title = 'What people say', extra = '') => sec('said', title, p.quote && p.by ? `<div class="qt">${extra}<blockquote>${p.quote}</blockquote><div class="by"><img src="${pic(p.by[0], p.by[1])}" alt=""><p><b>${p.by[1]}</b><small>${p.by[2]}</small></p></div></div>` : '');
const rates = (p, title = 'Rates', foot = '') => sec('rates', title, p.rates.length ? `<div class="rates">${p.rates.map(([l, v], i) => `<div class="rt" style="--i:${i}"><span>${l}</span><i></i><b>${v}</b></div>`).join('')}${foot}</div>` : '');
const links = (p, live, title = 'Links', extra = () => '') => {
  const shown = live ? p.socials.filter((s) => href(p.socialLinks?.[s])) : p.socials;
  const soc = shown.length ? `<div class="soc">${shown.map((s) => box(live, p.socialLinks?.[s], 'so', `<img src="${SO}${s}" alt="${s}">`, { tag: 'span' })).join('')}</div>` : '';
  const list = p.links.length ? `<div class="lks">${p.links.map(([im, b, s, , to], i) => box(live, to, `lk${im ? '' : ' no'}`, `${extra(i)}${im ? `<img class="im" src="${im}" alt=""${lazy(live)}>` : ''}<div class="tx"><b>${b}</b>${s ? `<small>${s}</small>` : ''}</div>${I('out', 17)}`, { count: 'website' })).join('')}</div>` : '';
  return sec('links', p.links.length ? title : soc ? 'Accounts' : '', list + soc);
};
/** Level, score and badges: all three are proof, so they stand together. */
const proofs = (p, title = '', badge = (x) => x) => sec('proof', title, p.level || p.ratings || p.badges.length ? `<div class="prf">${p.level ? `<div class="lv"><img src="${LV}${p.key}" alt=""><p><b>${p.name}</b><small>Level ${p.level}. ${p.range}</small></p></div>` : ''}${p.ratings ? `<div class="sc"><b>${p.score}</b><p>${five(Math.round(p.score))}<small>${ratingsSay(p)}</small></p></div>` : ''}</div>${p.badges.length ? `<div class="bd">${p.badges.map((k, i) => badge(`<div class="b1"><img src="${LV}${k}" alt=""><small>${BDG[k][0]}</small></div>`, i)).join('')}</div>` : ''}` : '');
const end = (p, live, title, say = `Tell ${p.first} what it is and when you need it.`, extra = '') => (live && (live.embedded || !live.end) ? '' : `<section class="s end">${extra}<h2>${title}</h2><p>${say}</p>${live ? `<a class="go1" href="${href(live.href)}"><b>${live.endLabel}</b></a>` : `<button class="go1"><b>Work with ${p.first}</b></button>`}</section>`);

/** One closed wave, drawn a few times at a turn: the fine line work on bonds and banknotes. */
const rosette = (() => {
  const turn = (r, a, k, n = 220) => 'M' + Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2, R = r + a * Math.sin(k * t); return `${(100 + R * Math.cos(t)).toFixed(1)} ${(100 + R * Math.sin(t)).toFixed(1)}`; }).join('L') + 'Z';
  const ring = (d, count, step) => Array.from({ length: count }, (_, i) => `<path d="${d}" transform="rotate(${(i * step).toFixed(2)} 100 100)"/>`).join('');
  let once = '';
  return () => (once ||= `<svg class="ros" viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width=".35" aria-hidden="true">${ring(turn(84, 11, 12), 6, 5)}${ring(turn(74, 7, 18), 5, 4)}</svg>`);
})();

const DRAW = {
  fashion: (p, live) => ({
    hero: `${nav(live)}<div class="shot">${face(p, live)}</div><div class="slab">${ob('lipstick')}</div>${name(p)}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `${nums(p)}${work(p, live, 'Brand looks', { pre: (i) => `<i class="tag"><b>Look ${i + 1}</b></i>` })}${said(p, 'From the front row')}${reels(p, live, 'On film')}${rates(p, 'Price tags')}${watch(p)}${proofs(p, 'Labels earned')}${links(p, live, 'Shop my links')}${end(p, live, 'Have something to launch?')}`,
  }),
  tech: (p, live) => ({
    hero: `${nav(live)}<div class="phone"><div class="scr"><img class="wall far" src="${p.big || pic(p.dp, p.first)}" alt="">${face(p, live, 'wall')}<i class="isl"></i><div class="clock">${name(p, 20)}<small>@${p.at}</small></div><div class="notes">${figures(p).slice(0, 4).map(([im, l, v], i) => `<div class="note" style="--i:${i}"><i>${im ? logo(im) : I('eye', 20)}</i><p><b>${v}</b><small>${l}</small></p></div>`).join('')}</div></div></div><div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `${asof(p)}${work(p, live, 'Brand work, installed', { post: (_, j) => (live && href(j[5]) ? '<i class="get">Open</i>' : '') })}${said(p, 'Messages')}${rates(p, 'Specs and prices')}${reels(p, live, 'Screen recordings')}${watch(p, 'Audience usage')}${proofs(p, 'System status')}${links(p, live, 'Home screen')}${end(p, live, 'Ready to ship something?')}`,
  }),
  food: (p, live) => ({
    hero: `<div class="cloth"></div>${nav(live)}<div class="dish">${ob('plate')}${face(p, live)}${ob('garnish')}</div><div class="board">${name(p)}${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `${nums(p)}${work(p, live, 'The menu: brand work')}${said(p, 'Compliments to the cook', '<span class="chk">Guest check</span>')}${reels(p, live, 'From the kitchen')}${rates(p, 'Price list')}${watch(p, 'Who comes to eat')}${proofs(p, 'House specials')}${links(p, live, 'Takeaway')}${end(p, live, 'Bring something to the table', `Tell ${p.first} what you are launching and when you need it.`)}`,
  }),
  travel: (p, live) => ({
    hero: `<div class="seat"><div class="view">${face(p, live)}</div>${ob('cabin')}</div>${nav(live)}<div class="pass"><div class="ph"><b>Boarding pass</b><span>@${p.at}</span></div>${name(p)}<div class="leg"><p><small>From</small><b>${p.city || 'India'}</b></p><svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 16v-2l-8-5V3.500a1.500 1.500 0 0 0-3 0V9l-8 5v2l8-2.500V19l-2 1.500V22l3.500-1 3.500 1v-1.500L13 19v-5.500z"/></svg><p><small>To</small><b>Your brand</b></p></div>${line(p)}<div class="stub">${p.reply ? `<p><small>Replies</small><b>${p.reply}</b></p>` : ''}<i class="bar"></i></div></div>${cta(live)}${mailLink(p, live)}`,
    main: `${sec('nums', 'Departures', figures(p).length ? `<div class="flap">${figures(p).map(([im, l, v], i) => `<div class="fl" style="--i:${i}"><span>${logo(im)}${l}</span><b>${letterList(unesc(v)).map((c, k) => `<i style="--k:${k}">${esc(c)}</i>`).join('')}</b></div>`).join('')}</div>${asof(p)}` : '')}${work(p, live, 'Places brands took me')}${said(p, 'Postcards home', '<i class="stp"></i>')}${reels(p, live, 'Out of the window')}${rates(p, 'Fares')}${watch(p, 'On board')}${proofs(p, 'Passport stamps')}${links(p, live, 'Luggage', () => '<i class="hole"></i>')}${end(p, live, 'Where should we go next?')}`,
  }),
  fitness: (p, live) => {
    const reps = Math.max(1, Math.round(52 / (len(full(p)) + 3)));
    return {
      hero: `${nav(live)}<div class="iron">${ob('weight')}${face(p, live)}<svg class="turn" viewBox="0 0 400 400" aria-hidden="true"><path id="nd-ring" fill="none" d="M200 32a168 168 0 1 1-.01 0"/><text textLength="1040" lengthAdjust="spacing"><textPath href="#nd-ring">${Array.from({ length: reps }, () => `${full(p)} / `).join('')}</textPath></text></svg></div>${name(p, 26)}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
      main: `${nums(p, 'On the bar')}${work(p, live, 'Brand work', { pre: (i) => `<i class="set">Set ${i + 1}</i>` })}${said(p, 'From the corner')}${reels(p, live, 'Training tape')}${rates(p, 'Price per set')}${watch(p, 'Who trains with me')}${proofs(p, 'Personal bests')}${links(p, live, 'Gym bag')}${end(p, live, 'Got something heavy to lift?')}`,
    };
  },
  gaming: (p, live) => ({
    hero: `${nav(live)}<div class="unit">${ob('handheld')}<div class="lcd">${face(p, live)}<div class="hud"><b>@${p.at}</b>${p.level ? `<span>LV ${p.level}</span>` : ''}</div><div class="sel">${name(p, 16)}</div></div></div>${p.line || meta(p) ? `<div class="dlg">${p.line ? `<p>${p.line}<i></i></p>` : ''}${meta(p)}</div>` : ''}${cta(live)}${mailLink(p, live)}`,
    main: `${nums(p, 'Stats')}${work(p, live, 'Quests done with brands', { post: () => '<i class="clr">Clear!</i>' })}${proofs(p, 'Inventory')}${reels(p, live, 'Cartridges')}${said(p, 'Player 2 says')}${rates(p, 'Item shop')}${watch(p, 'Who is playing')}${links(p, live, 'Warp zones')}${end(p, live, 'Press start?')}`,
  }),
  finance: (p, live) => ({
    hero: `${nav(live)}<div class="bond"><i class="co a"></i><i class="co b"></i><i class="co c"></i><i class="co d"></i><div class="oval">${rosette()}${face(p, live)}</div>${name(p)}${line(p)}${meta(p)}<div class="sig"><span>@${p.at}</span>${figures(p)[0] ? `<b>${figures(p)[0][2]}</b>` : ''}</div></div>${cta(live)}${mailLink(p, live)}`,
    main: `${nums(p, 'Holdings', (x) => x.replace('<b>', `${rosette()}<b>`))}${work(p, live, 'Brand work, on the books')}${rates(p, 'Statement of rates')}${said(p, 'A reference', '<i class="seal"></i>')}${reels(p, live)}${watch(p, 'Who follows')}${proofs(p, 'Ratings and standing')}${links(p, live)}${end(p, live, 'Put your launch to work', undefined, ob('coins'))}`,
  }),
  lifestyle: (p, live) => ({
    hero: `<i class="grip"></i>${nav(live)}<div class="pol">${ob('lemon')}${face(p, live)}${name(p)}</div>${p.line ? `<div class="memo">${ob('pin')}${line(p)}</div>` : ''}${ob('mug')}${ob('magnet')}<div class="strip">${ob('masking')}${meta(p)}</div>${cta(live)}${mailLink(p, live)}`,
    main: `${nums(p)}${work(p, live, 'Things I made with brands', { pre: (i) => ob(['magnet', 'lemon', 'mug', 'pin'][i % 4], 'mg') })}${rates(p, 'Price list')}${said(p, 'A note someone left', ob('masking', 'tp'))}${reels(p, live, 'On video')}${watch(p, 'Who drops by')}${proofs(p, 'Gold stars')}${links(p, live, 'Things I love')}${end(p, live, 'Leave me a note')}`,
  }),
  education: (p, live) => ({
    hero: `${nav(live)}<div class="book">${ob('notebook')}<div class="label"><dl><div><dt>Name</dt><dd>${name(p, 18)}</dd></div>${p.city ? `<div><dt>Place</dt><dd>${p.city}</dd></div>` : ''}${p.reply ? `<div><dt>Replies</dt><dd>${p.reply}</dd></div>` : ''}</dl></div><div class="snap">${ob('steel_clip')}${face(p, live)}</div>${p.line ? `<div class="subj">${line(p)}</div>` : ''}</div>${cta(live)}${mailLink(p, live)}`,
    main: `<div class="ruled">${nums(p, 'Report card')}${work(p, live, 'Brand work', { post: (_, j) => (j[4] === 'self' ? '' : '<svg class="mark" viewBox="0 0 60 50" aria-hidden="true"><path d="M5 28c6 4 10 10 14 17C27 27 38 13 56 4" fill="none" stroke="#D3222A" stroke-width="5" stroke-linecap="round"/></svg>') })}${said(p, 'Teacher’s remark')}${rates(p, 'Table of fees')}${watch(p, 'The class')}${reels(p, live, 'Lessons on video')}${proofs(p, 'Merit badges')}${links(p, live, 'Further reading')}${end(p, live, 'Any questions?')}</div>`,
  }),
  entertainment: (p, live) => ({
    hero: `${nav(live)}<div class="sign">${ob('marquee')}<div class="let"><small>Now showing</small>${name(p, 20)}</div></div><div class="post">${face(p, live)}<div class="bill">${line(p)}${meta(p)}</div></div>${cta(live)}${mailLink(p, live)}`,
    main: `${nums(p, 'Box office')}${work(p, live, 'Features with brands')}${said(p, 'The reviews are in')}${reels(p, live, 'Trailers')}${rates(p, 'Tickets')}${watch(p, 'In the audience')}${proofs(p, 'Awards')}${links(p, live, 'In the foyer')}${end(p, live, 'Want a part in the next one?')}`,
  }),
  sports: (p, live) => ({
    hero: `${nav(live)}<div class="card">${p.level ? `<div class="no"><b>${p.level}</b><small>level</small></div>` : ''}${face(p, live)}${name(p, 24)}</div>${ob('ball')}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `${nums(p, 'Scoreboard')}${work(p, live, 'Matches with brands', { pre: () => '<i class="vs">vs</i>' })}${said(p, 'From the commentary box')}${reels(p, live, 'Highlights')}${rates(p, 'Match fees')}${watch(p, 'In the stands')}${proofs(p, 'Trophy cabinet')}${links(p, live, 'Kit bag')}${end(p, live, 'Pick me for your team')}`,
  }),
  parenting: (p, live) => {
    const tone = ['red', 'yellow', 'green', 'blue'];
    const blocks = (w, from) => (LATIN.test(unesc(w)) ? letterList(unesc(w)) : [unesc(w)]).map((c, i) => `<i class="${c.trim().length > 1 ? 'w' : ''}" style="background-image:url(${OB}block_${tone[(i + from) % 4]});--i:${i}">${esc(c)}</i>`).join('');
    const c = Math.max(4, room(p.first), room(p.last));
    return {
      hero: `${nav(live)}<div class="crayon">${face(p, live)}</div><h1 class="toys" style="--c:${c}" aria-label="${full(p)}"><span aria-hidden="true">${blocks(p.first, 0)}</span>${p.last ? `<span aria-hidden="true">${blocks(p.last, 2)}</span>` : ''}</h1><div class="say">${line(p)}<div class="meta">${tick(p) ? `<span>${tick(p, 17)}Verified</span>` : ''}</div>${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
      main: `${nums(p, 'Look how we’ve grown')}${work(p, live, 'Stories with brands', { pre: (i) => `<i class="pg">${i + 1}</i>` })}${said(p, 'Kind words')}${reels(p, live, 'Little films')}${rates(p, 'Our rates')}${watch(p, 'Who reads along')}${proofs(p, 'Stickers')}${links(p, live, 'Toy box')}${end(p, live, 'Come and play')}`,
    };
  },
  decor: (p, live) => ({
    hero: `${nav(live)}<div class="hang"><i class="nail"></i><div class="frm"><div class="art">${face(p, live)}</div>${ob('frame')}</div></div>${name(p)}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div><i class="skirt"></i>`,
    main: `${nums(p, 'Colour card')}${work(p, live, 'Rooms and brands')}${said(p, 'From the guest book')}${rates(p, 'Estimate')}${reels(p, live, 'On video')}${watch(p, 'Who visits')}${proofs(p, 'On the shelf')}${links(p, live, 'Drawers', () => ob('brass', 'knob'))}${end(p, live, 'Shall we do up something together?')}`,
  }),
  art: (p, live) => ({
    hero: `<i class="crop"></i>${nav(live)}<div class="print"><i class="sun"></i><div class="ink">${face(p, live)}</div></div>${name(p, 24)}${ob('brayer')}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `${nums(p, 'Edition size')}${work(p, live, 'Made for brands')}${said(p, 'Written on the wall')}${reels(p, live, 'In the studio')}${rates(p, 'Prices')}${watch(p, 'Who looks')}${proofs(p, 'Stamps')}${links(p, live, 'Take one home')}${end(p, live, 'Commission something')}`,
  }),
  music: (p, live) => ({
    hero: `${nav(live)}<div class="lp"><div class="disc">${ob('vinyl')}</div><div class="sleeve">${face(p, live)}<span class="st33">33⅓</span></div></div>${name(p, 24)}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `${nums(p, 'On the charts')}${work(p, live, 'Side A: brand work', { pre: (i) => `<i class="trk">A${i + 1}</i>` })}${reels(p, live, 'Side B: reels')}${said(p, 'Liner notes')}${watch(p, 'Who is listening')}${rates(p, 'Booking')}${proofs(p, 'Gold discs')}${links(p, live, 'More from me')}${end(p, live, 'Let’s make a hit')}`,
  }),
  comedy: (p, live) => ({
    hero: `${nav(live)}<div class="pnl a">${face(p, live)}${p.line ? `<div class="bub">${line(p)}</div>` : ''}</div><div class="pnl b">${name(p, 24)}</div><div class="pnl c">${ob('banana')}<div>${meta(p)}${cta(live)}${mailLink(p, live)}</div></div>`,
    main: `${nums(p, 'Big numbers!')}${work(p, live, 'Brand episodes', { pre: (i) => `<i class="ep">Ep. ${i + 1}</i>` })}${said(p, 'They laughed')}${reels(p, live, 'Bits')}${rates(p, 'Ticket prices')}${watch(p, 'Who is laughing')}${proofs(p, 'Ta-da!')}${links(p, live, 'Read more')}${end(p, live, 'Knock knock. Who’s there?', 'You, with something to launch.')}`,
  }),
  business: (p, live) => ({
    hero: `${nav(live)}<div class="desk">${ob('pen')}<div class="vc"><div class="v1">${name(p, 20)}${line(p)}</div><div class="v2">${meta(p)}<span>influnet.io/${p.at}</span></div></div><div class="id">${ob('clip')}${face(p, live)}</div></div>${cta(live)}${mailLink(p, live)}`,
    main: `${nums(p, 'At a glance')}${work(p, live, 'Case files', { pre: (_, j) => `<i class="tab">${j[1]}</i>` })}${said(p, 'Reference letter', ob('tape_red'))}${rates(p, 'Quotation')}${watch(p, 'Audience')}${reels(p, live, 'Presentations')}${proofs(p, 'Credentials')}${links(p, live, 'Attachments')}${end(p, live, 'Put it on my desk')}`,
  }),
  environment: (p, live) => ({
    hero: `${nav(live)}<div class="sol">${face(p, live)}</div>${name(p, 24)}<div class="say">${line(p)}${meta(p)}${cta(live)}${mailLink(p, live)}</div>`,
    main: `<div class="grd">${ob('soil')}</div>${nums(p, 'Roots')}${work(p, live, 'Grown with brands')}${said(p, 'What people dug up')}${reels(p, live, 'In the field')}${watch(p, 'Who it reaches')}${rates(p, 'Rates')}${proofs(p, 'Rare finds')}${links(p, live, 'Dig deeper')}${end(p, live, 'Plant something with me')}`,
  }),
};

export function renderNiche(topic: NicheDesign, person: DesignPerson, art: DesignPictures, live?: LivePage): string {
  const p = { ...safe(person), wide: NAME_WIDTHS[topic.key] }, on = live && safe(live);
  const { hero, main } = DRAW[topic.key](p, on);
  return paint(`<div class="nd n-${topic.key}${on ? '' : ' pv'}${on?.embedded ? ' em' : ''}"><div class="in"><header class="hero">${hero}</header><main class="body">${main}<div class="ft"><img src="${LOGO}" alt=""><span>influnet.io/${p.at}</span></div></main></div></div>`, art);
}
