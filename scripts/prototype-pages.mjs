/**
 * Draws the "new ideas" screens of the v3 prototype: the new public page, links,
 * templates and business checks. None of this is in the app yet.
 *
 *   node scripts/prototype-pages.mjs
 *
 * Writes docs/design/mobile-v3/screens/new-*.html and pages.js. The look is in
 * docs/design/mobile-v3/pages.css. capture-prototype.mjs does not touch any of these.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderDesign } from '../apps/mobile/lib/page-designs/render.ts';
import { samplePerson } from '../apps/mobile/lib/page-designs/sample.ts';
import { build } from 'esbuild';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../docs/design/mobile-v3');

const P = {
  back: '<path d="m15 18-6-6 6-6"/>', next: '<path d="m9 18 6-6-6-6"/>', share: '<path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M10 14a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1 1M14 10a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1-1"/>', out: '<path d="M7 17 17 7M8 7h9v9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', grip: '<path d="M5 9h14M5 15h14"/>', call: '<path d="M21 16.5v3a2 2 0 0 1-2.2 2A18 18 0 0 1 2.5 5.200A2 2 0 0 1 4.500 3h3a1.500 1.500 0 0 1 1.500 1.300l.6 3a1.500 1.500 0 0 1-.4 1.400L8 10a14 14 0 0 0 6 6l1.300-1.200a1.500 1.500 0 0 1 1.400-.4l3 .6a1.500 1.500 0 0 1 1.300 1.500Z"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5M9 13h6M9 17h4"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2.500"/><path d="m4 7 8 6 8-6"/>', shop: '<path d="M4 10v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM10 20v-5h4v5"/>',
  img: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.800"/><path d="m4 18 5-5 4 4 3-3 4 4"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2.500"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', alert: '<path d="M12 4 2.500 20h19ZM12 10v4M12 17.200v.1"/>',
};
const I = (n, s = 20, w = 2) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;
const TICK = (s = 24, c = '#1D7CF2') => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" role="img" aria-label="Verified"><path fill="${c}" d="m12 1.500 2.700 2 3.400-.2 1 3.200 2.800 1.900-1.100 3.200 1.100 3.200-2.800 1.900-1 3.200-3.400-.2-2.700 2-2.700-2-3.400.2-1-3.200-2.800-1.900 1.100-3.200-1.100-3.200 2.800-1.900 1-3.200 3.400.2Z"/><path d="m8 12 2.800 2.800L16 9.500" fill="none" stroke="#fff" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const go = (to) => (to ? ` data-go="${to}"` : '');
const btn = (t, to, k = '', ic = '') => `<button class="b ${k}"${go(to)}>${ic ? I(ic) : ''}<b>${t}</b></button>`;
const foot = (...b) => `<div class="foot">${b.join('')}</div>`;
const hd = (t, right = '<span></span>') => `<header class="hd"><button class="ib" data-go="back" aria-label="Back">${I('back', 26)}</button><h1>${t}</h1>${right}</header>`;
const row = (left, b, s, right = '', to = '') => `<div class="r"${go(to)}>${left}<div class="g"><b>${b}</b>${s ? `<small>${s}</small>` : ''}</div>${right}</div>`;
const ic = (n, k = '') => `<span class="ic ${k}">${I(n)}</span>`;
const pic = (s) => `<span class="ic"><img src="../${s}" alt=""></span>`;
const chev = I('next', 18);
const c = (h, k = '') => `<div class="c ${k}">${h}</div>`;
const pad = (...h) => `<div class="scroll"><div class="pad">${h.join('\n')}</div></div>`;
const chip = (t, k = '', i = '') => `<span class="chip ${k}">${i ? I(i, 14, 2.6) : ''}<b>${t}</b></span>`;
const sw = (on, name) => `<button class="sw ${on ? 'on' : ''}" data-sw role="switch" aria-checked="${on}" aria-label="${name}"></button>`;
const fld = (l, v = '', ph = '', hint = '') => `<label class="fld"><small>${l}</small><input value="${v}" placeholder="${ph}"></label>${hint ? `<p class="hint" style="margin-top:-6px">${hint}</p>` : ''}`;
const star = '<img class="star" src="../img/level-up/star.webp" alt="stars">';

/* ───────── The designs themselves live with the app, so the two never differ ───────── */
const ART = { level: (k) => `../img/level-up/${k}.webp`, social: (n) => `../art/social-${n}.png`, logo: '../art/logo-mark.png' };
const picAt = (k) => (/-dp$/.test(k) ? `../img/pages/${k}.jpg` : `../img/${k}.jpg`);
const PEOPLE = Object.fromEntries(['arjun', 'meera'].map((w) => [w, samplePerson(w, picAt)]));
const page = (t, opts) => renderDesign(t, PEOPLE.arjun, ART, opts);
const site = (p, more = {}) => ({ site: { ...PEOPLE[p], kind: 'spotlight', ...more } });
const QUOTE = `<section><h2>What brands say</h2><div class="cc qt"><blockquote>${PEOPLE.arjun.quote}</blockquote><div class="by"><img src="../img/cv2.jpg" alt=""><p>Brewlane Coffee<small>Rated 5 out of 5</small></p></div></div></section>`;

/* ───────── Pieces used twice ───────── */
const tpl = ([k, n, s], own) => `<div class="tp ${k === own ? 'on' : ''}" data-go="${s === 0 ? `new-page-${k}` : s <= 64 ? 'page-designs' : 'page-designs'}"><span class="im"><img class="sh" src="../img/pages/${k}.webp" alt="${n} template"></span><div class="row bt"><b>${n}</b>${k === own ? chip('In use', 'ac') : s ? `<span class="chip">${star.replace('class="star"', 'class="star" style="width:16px;height:16px"')}<b>${s}</b></span>` : chip('Free')}</div></div>`;
const steps = (n) => `<div class="step" role="img" aria-label="Step ${n} of 3">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
const edit = (im, b, s, on = true) => `<div class="r"><span class="grip">${I('grip')}</span>${im ? `<img class="th" src="../img/${im}.jpg" alt="">` : `<span class="th ic">${I('link')}</span>`}<div class="g" data-go="new-link-found"><b>${b}</b><small>${s}</small></div>${sw(on, b)}</div>`;
const linkRows = [['rl2', 'The hill café guide', 'Big card · 1,204 taps'], ['cv4', 'My earbuds', 'Half card · 640 taps'], ['cv3', 'Walking shoes', 'Half card · 512 taps'], ['cv2', 'Cold brew, 15% off', 'Row · 388 taps'], ['', 'Join the Sunday letter', 'Row · 207 taps'], ['', 'Print shop', 'Row · 96 taps']];
const plusLink = `<button class="ib" data-go="new-link-add" aria-label="Add a link">${I('plus', 24)}</button>`;
const list = (rows, head) => `${hd('Links', plusLink)}${pad(head, c(rows.map((r) => edit(...r)).join(''), 'flush'), '<p class="hint mid">Drag to change the order. Switch one off to hide it and keep it here.</p>')}`;

const CHECKS = (g, a, e, p) => c([['doc', 'GST registration', g], ['shop', 'Business address', a], ['mail', 'Business email', e], ['call', 'A call from our team', p]].map(([i, b, [s, k]]) => row(ic(k === 'ok' ? 'check' : i, k), b, s, ...(i === 'mail' && !k ? [chev, 'b-verify'] : []))).join(''), 'flush');

/* ───────── Screens: id, title, where it would live, html, why ───────── */
const FLOWS = [
  { id: 'new-folio', section: 'page', name: 'New: portfolio website', role: 'creator', screens: [
    ['new-folio', 'Arjun, scroll it', '{username}', site('arjun'), 'It only needs the profile photo. The photo is one side of a coin. Scroll, and the coin flips over to show the level badge. Then badges, followers, star ratings, work, reels, links and rates. Drag the coin to spin it.'],
    ['new-folio-laptop', 'The same page on a laptop', '{username}', site('arjun'), 'One page for every screen size. This is what a brand sees at a desk.', true],
    ['new-folio-meera', 'A small creator, 14K followers', '{username}', site('meera'), 'The colours come from the level badge, so this page is teal where Arjun is red and gold. A new creator with three badges and one rating still gets a full show, with no empty boxes.'],
    ['new-folio-letter', 'No photo at all', '{username}', site('meera', { dp: '' }), 'If Instagram gives us no photo, the coin carries the first letter of the name.'],
    ['new-folio-links', 'Links, for the Instagram bio', '{username}/links', site('arjun', { kind: 'links' }), 'Followers who tap the link in the bio want the links, not the whole show. So the links also have their own short address. 10 links are free, more needs Pro.'],
    ['new-folio-cut', 'Extra: with a cut-out photo', '{username}', site('arjun', { kind: 'cut', cut: '../img/pages/arjun-cut.webp' }), 'The opening you saw first. It needs a large photo with the background removed, so it is an extra for creators who have one.'],
  ] },
  { id: 'new-ideas', section: 'page', name: 'New: two other ideas', role: 'creator', screens: [
    ['new-gallery', 'Gallery, walk through it', '{username}', site('arjun', { kind: 'gallery' }), 'Scroll down and you walk sideways through a gallery. A frame makes any photo look good, even a small profile photo.'],
    ['new-gallery-laptop', 'Gallery on a laptop', '{username}', site('arjun', { kind: 'gallery' }), 'The same walk on a wide screen.', true],
    ['new-story', 'Story, it plays by itself', '{username}', site('arjun', { kind: 'story' }), 'Plays like Instagram stories. Tap the right side for next and the left side to go back. Hold to pause.'],
    ['new-story-laptop', 'Story on a laptop', '{username}', site('arjun', { kind: 'story' }), 'The arrow keys work too.', true],
  ] },
  { id: 'new-page', section: 'page', name: 'New: public page', role: 'creator', screens: [
    ['new-page-studio', 'Studio, the free page', '{username}', page('studio'), 'Order: who, proof, numbers, brand work, reels, audience, reviews, rates. Badges sit straight under the name because a brand decides on trust first.'],
    ['new-page-links', 'The Links tab', '{username}/links', page('studio', { tab: 'links' }), 'Brands read Work, followers use Links. One address, two tabs, and /links opens this tab directly for an Instagram bio.'],
    ['new-page-work', 'One project up close', '{username}/work/{id}', `<div class="scroll"><div class="pp t-studio"><div class="hero"><div class="nav"><button class="ib" data-go="back" aria-label="Back">${I('back', 24)}</button><button class="ib" aria-label="Share">${I('share')}</button></div><img class="face" style="height:400px" src="../img/cv2.jpg" alt=""></div>
<section style="margin-top:22px"><small class="pf y" style="margin:0 0 8px">${I('check', 15, 2.8)}Done on Influnet, Nov 2026</small><h1 style="font-size:28px">Seven mornings, one cold brew</h1><p style="margin-top:10px">Brewlane Coffee wanted people to try cold brew at home in winter. I made it part of the family breakfast for a week and let my father be the critic.</p></section>
<section style="margin-top:24px"><div class="nums"><div class="cc num"><b>41L</b><small>views</small></div><div class="cc num"><b>38K</b><small>saves</small></div><div class="cc num"><b>9,200</b><small>link taps</small></div><div class="cc num"><b>6.1%</b><small>engagement</small></div></div></section>
<section><h2>What I made</h2><div class="cc rate"><div><span>Reel</span><b>1</b></div><div><span>Stories</span><b>7</b></div><div><span>Ready in</span><b>9 days</b></div></div></section>${QUOTE}
<section class="end"><button data-go="b-request-new"><b>Work with Arjun</b></button></section></div></div>`, 'A brand wants to see what was asked, what was made and what it did. Views from Influnet projects are read from the post, not typed in.'],
    ['new-page-cover', 'Cover, free', '{username}', page('cover'), 'A magazine front page. Second free choice, so nobody is stuck with one look.'],
    ['new-page-bento', 'Bento, 40 stars', '{username}', page('bento'), 'Blocks of colour. Good for comedy, tech and food.'],
    ['new-page-night', 'Night, 80 stars', '{username}', page('night'), 'Dark and cinematic, with work you swipe through. Good for film, music and fitness.'],
    ['new-page-post', 'Postcard, 120 stars', '{username}', page('post'), 'A travel wall. The place under the photo and the stamp come from the creator city.'],
    ['new-page-laptop', 'Studio on a laptop', '{username}', page('studio', { wide: true }), 'Many brands open this at a desk. The person stays on the left while the work scrolls.', true],
  ] },
  { id: 'new-build', section: 'page', name: 'New: build your page', role: 'creator', screens: [
    ['new-build-ready', 'What to do before a campaign', 'page', `${hd('My page', `<button class="ib" data-go="new-page-studio" aria-label="See my page">${I('eye', 22)}</button>`)}${pad(
      '<h2 class="big">Your page works for you before any campaign does</h2><p class="sub">Brands open it before they write to you.</p>',
      c(`<div class="row bt"><b>4 of 7 ready</b><small>influnet.io/arjunnair</small></div><div class="bar" style="margin-top:12px"><i style="width:57%"></i></div>`),
      '<h3 class="lab">Next, in this order</h3>',
      c(row(pic('art/job-laptop.webp'), 'Add a past project', 'Paid or not, on Influnet or not', chev, 'new-build-work') + row(pic('art/art-camera.webp'), 'Pick your best three reels', 'They show first on your page', chev, 'new-build-sections') + row(pic('art/art-megaphone.webp'), 'Add links', 'Shops, videos, your newsletter', chev, 'new-link-empty'), 'flush'),
      '<h3 class="lab">Done</h3>',
      c(['Photo and one line about you', 'Instagram verified', 'Rates', 'City and what you make'].map((t) => row(ic('check', 'ok'), t, '')).join(''), 'flush'))}`, 'Gives a creator something useful to do while business approvals are slow. Each step also makes the page better for the brand.'],
    ['new-build-sections', 'Edit section by section', 'page/sections', `${hd('Edit my page', `<button class="ib" data-go="new-page-studio" aria-label="See my page">${I('eye', 22)}</button>`)}${pad(
      c(`<div class="r" data-go="page-designs" style="padding:0"><img src="../img/pages/studio.webp" alt="" style="width:74px;height:112px;object-fit:cover;object-position:top;border-radius:14px"><div class="g"><small>Template</small><b style="font-size:19px">Studio</b><small>Change how the whole page looks</small></div>${chev}</div>`),
      '<h3 class="lab">Sections</h3>',
      c([['Level and badges', '6 badges', 1], ['Numbers', 'Instagram and YouTube', 1], ['Brand work', '4 projects · Large cards', 1], ['Reels and videos', '3 picked · Sideways', 1], ['Who watches', 'Age and cities', 1], ['What brands say', '1 review · Big quote', 1], ['Rates', 'Hidden from everyone', 0]].map(([b, s, on]) => `<div class="r"><span class="grip">${I('grip')}</span><div class="g" data-go="${b === 'Brand work' ? 'new-build-work' : 'profile-design'}"><b>${b}</b><small>${s}</small></div>${sw(on, b)}</div>`).join(''), 'flush'),
      '<p class="hint mid">Drag to change the order. Your name always stays on top.</p>')}${foot(btn('Publish', 'new-page-studio', 'ac'))}`, 'Today the order is fixed. This adds order and on/off, and keeps the designs per section that already exist.'],
    ['new-build-work', 'Add a past project', 'portfolio/add', `${hd('Add a past project')}${pad(
      '<p class="sub" style="margin:0">Anything you made for a brand counts, even before you joined Influnet.</p>',
      `<div class="c" style="padding:0;overflow:hidden"><img src="../img/cv3.jpg" alt="" style="width:100%;height:190px;object-fit:cover"><div style="padding:14px 16px"><b>Picture found from your link</b><small>instagram.com/reel/C9xT2</small></div></div>`,
      fld('Brand', 'Strideon Shoes'), fld('Give it a title', 'Dehradun on foot in 24 hours'), fld('What did the brand want?', '', 'One or two lines'),
      '<h3 class="lab">What you made</h3><div class="pick" data-many><button class="on"><b>Reel</b></button><button><b>Story</b></button><button><b>YouTube video</b></button><button><b>Photos</b></button></div>',
      fld('What it did', '19L views, 12K saves', '', 'If the post is public we read the views ourselves.'))}${foot(btn('Save and ask the brand', 'new-build-proof', 'ac'), btn('Save only', 'portfolio', 'tx'))}`, 'Builds on the existing Add past work screen with the brief, what was made and the result. Free plan still holds 5 pieces.'],
    ['new-build-proof', 'Ask the brand to confirm', 'portfolio/confirm', `${hd('Ask for a yes')}${pad(
      '<img class="art" src="../art/job-deal.webp" alt="">',
      '<h2 class="big mid">Get this project confirmed</h2><p class="sub mid">Send Strideon Shoes a link. One tap from them and the label on your page changes.</p>',
      c(row(ic('doc'), 'Added by Arjun', 'What your page says now') + row(ic('check', 'ok'), 'Confirmed by the brand', 'What it says after their yes'), 'flush'),
      fld('Their work email', '', 'name@strideon.example', 'It has to match the brand website, so nobody can confirm their own work.'))}${foot(btn('Send the link', 'portfolio', 'ac'), btn('Not now', 'portfolio', 'tx'))}`, 'Three honest labels: Done on Influnet, Confirmed by the brand, Added by the creator. It also brings new businesses in.'],
  ] },
  { id: 'new-links', section: 'page', name: 'New: links', role: 'creator', screens: [
    ['new-link-empty', 'No links yet', 'links', `${hd('Links')}${pad('<img class="art" src="../art/art-bag.webp" alt="" style="margin-top:34px">', '<h2 class="big mid">One link for your bio, all your links behind it</h2><p class="sub mid">Shops, videos, discount codes, your newsletter. We bring in the picture and title.</p>', c(row(ic('link', 'now'), 'influnet.io/arjunnair/links', 'Put this in your Instagram bio'), 'flush'), '<p class="hint mid">10 links are free.</p>')}${foot(btn('Add your first link', 'new-link-add', 'ac', 'plus'))}`, 'Replaces a separate link page. The address is the one creators already paste in their bio to verify.'],
    ['new-link-add', 'Paste a link', 'links/add', `${hd('Add a link')}${pad(fld('Link', '', 'Paste it here', 'Instagram, YouTube, Amazon, your own shop, anything.'), '<h3 class="lab">From your clipboard</h3>', c(row(ic('link', 'now'), 'tonewave.example/buds-air', 'Tap to use', chev, 'new-link-found') + row(ic('link', 'now'), 'letters.example/arjun', 'Tap to use', chev, 'new-link-plain'), 'flush'))}`, 'Two sample links: one page has a picture, the other does not.'],
    ['new-link-found', 'The page has a picture', 'links/add', `${hd('Add a link')}${pad('<div class="pp t-studio" style="background:none;min-height:0;padding:0"><div class="lk cc top"><img class="im" src="../img/cv4.jpg" alt=""><div class="tx"><div><b>My earbuds</b><small>tonewave.example</small></div>' + I('out', 18) + '</div></div></div>', '<h3 class="lab">Size</h3><div class="pick" data-one><button class="on"><b>Big</b></button><button><b>Half</b></button><button><b>Row</b></button></div>', fld('Title', 'My earbuds'), fld('Line under it', '', 'Optional'), c(row(ic('img'), 'Use my own picture', 'Instead of the one we found', chev), 'flush'))}${foot(btn('Add link', 'new-link-list', 'ac'))}`, 'The card above is exactly what followers will see.'],
    ['new-link-plain', 'The page has no picture', 'links/add', `${hd('Add a link')}${pad('<div class="pp t-studio" style="background:none;min-height:0;padding:0"><div class="lk cc row1"><div class="tx" style="padding:20px 18px"><div><b>Join the Sunday letter</b><small>One story from the hills each week. Free, and easy to leave.</small></div>' + I('out', 18) + '</div></div></div>', '<p class="hint">This page has no picture, so it shows as words. That is fine, or add your own.</p>', fld('Title', 'Join the Sunday letter'), fld('Line under it', 'One story from the hills each week. Free, and easy to leave.'), c(row(ic('img'), 'Add a picture', 'From your phone', chev), 'flush'))}${foot(btn('Add link', 'new-link-list', 'ac'))}`, 'No grey placeholder box: a words-only card is its own design.'],
    ['new-link-list', 'Your links', 'links', list(linkRows, c(`<div class="row bt"><b>6 of 10 free links</b><small>3,047 taps this month</small></div><div class="bar" style="margin-top:12px"><i style="width:60%"></i></div>`)) + foot(btn('See my links page', 'new-page-links', 'li')), 'Taps per link tell the creator what works, and give a brand proof when a code or shop is theirs.'],
    ['new-link-full', 'Ten links used', 'links', `${list(linkRows, c('<div class="row bt"><b>10 of 10 free links</b><small>4,310 taps this month</small></div><div class="bar" style="margin-top:12px"><i style="width:100%"></i></div>'))}<div class="dim" data-go="new-link-list"></div><div class="sheet"><img class="art" style="width:104px;height:104px" src="../art/pro-crown.webp" alt=""><h2 class="big mid">Your 10 free links are used</h2><p class="sub mid">With Pro you can add as many as you like.</p>${c(row('', 'Influnet Pro', 'More links, more campaigns, all your visitors', '<span class="v">₹999 a month</span>'), 'flush')}${btn('See Pro', 'plan', 'ac')}${btn('Hide a link instead', 'new-link-list', 'li')}</div>`, 'Hidden links do not count towards 10. If Pro ends, extra links are hidden and never deleted.'],
  ] },
  { id: 'new-trust', name: 'New: is this brand real?', role: 'creator', screens: [
    ['new-trust-request', 'Request from a checked business', 'requests/{id}', `${hd('Request')}${pad('<img src="../img/cv5.jpg" alt="" style="width:100%;height:180px;object-fit:cover;border-radius:22px">', `<div class="row" data-go="new-trust-brand"><img class="th" src="../img/cv5.jpg" alt=""><div><div class="row" style="gap:5px"><b>Poppy &amp; Fig</b>${TICK(18, '#6B3DF0')}</div>${chip('Checked business', 'ok', 'check')}</div></div>`, '<h2 class="big">One reel for our weekend menu</h2>', c(row('', 'Offer', '', '<span class="v">₹60,000</span>') + row('', 'Post by', '', '<span class="v">10 Jan 2027</span>'), 'flush'), c(row(ic('check', 'ok'), 'GST, address and phone checked', 'By Influnet on 27 Dec 2026', chev, 'new-trust-brand'), 'flush'))}${foot(`<div class="two">${btn('Decline', 'request-decline', 'li')}${btn('Accept', 'request-accept', 'ac')}</div>`)}`, 'The answer to "is this brand real?" sits on the request itself, not on another page.'],
    ['new-trust-wait', 'Request from an unchecked one', 'requests/{id}', `${hd('Request')}${pad(`<div class="row"><span class="th ic">${I('shop', 26)}</span><div><b style="font-size:17px">Glowleaf Naturals</b><br>${chip('Not checked yet', 'wait', 'clock')}</div></div>`, '<h2 class="big">Face serum, two reels</h2>', c(row('', 'Offer', '', '<span class="v">₹35,000</span>') + row('', 'Post by', '', '<span class="v">18 Jan 2027</span>'), 'flush'), c(`<div class="row" style="align-items:flex-start;gap:12px">${ic('alert', 'wait')}<div><b>We are still checking this business</b><small>You can talk to them. Until the check is done, keep payment on Influnet and do not send money, OTPs or bank details.</small></div></div>`), c(row(ic('clock', 'now'), 'Tell me when they are checked', '', sw(true, 'Tell me when they are checked')), 'flush'))}${foot(`<div class="two">${btn('Decline', 'request-decline', 'li')}${btn('Accept', 'request-accept', 'ac')}</div>`)}`, 'Keeps today\'s rule: a business waiting for review can send a request. This makes the wait visible and says what to be careful about.'],
    ['new-trust-brand', 'What we checked', 'business/{id}', `${hd('Poppy &amp; Fig')}${pad(`<div class="mid"><img src="../img/cv5.jpg" alt="" style="width:112px;height:112px;border-radius:30px;object-fit:cover;margin:0 auto 14px;box-shadow:var(--lift)"><h2 class="big">Poppy &amp; Fig ${TICK(22, '#6B3DF0').replace('<svg', '<svg style="display:inline-block;vertical-align:-3px"')}</h2><p class="sub" style="margin-top:4px">Café and bakery in Mumbai</p></div>`, '<h3 class="lab">What we checked</h3>', CHECKS(['Active, name matches', 'ok'], ['Bandra West, Mumbai', 'ok'], ['On their own website address', 'ok'], ['We spoke to the owner, 27 Dec 2026', 'ok']), '<h3 class="lab">With creators here</h3>', c(row('', 'Projects finished', '', '<span class="v">6</span>') + row('', 'Paid on time', '', '<span class="v">6 of 6</span>') + row('', 'Rated by creators', '', '<span class="v">4.8</span>'), 'flush'))}${foot(btn('Message this brand', 'chat'))}`, 'Shows what was checked and when, never the GST number, the full address or the phone.'],
  ] },
  { id: 'new-check', name: 'New: get your business checked', role: 'brand', screens: [
    ['new-check-start', 'Start', 'verification', `${hd('Get checked')}${pad('<img class="art" src="../art/job-deal.webp" alt="">', '<h2 class="big mid">Show creators your business is real</h2><p class="sub mid">About 5 minutes from you, then one short call from us.</p>', CHECKS(['Your GST number', ''], ['Where you work from', ''], ['We send a code to it', ''], ['At a time you choose', '']), '<p class="hint mid">Creators see that each check is done. They never see your GST number, papers or phone.</p>')}${foot(btn('Start', 'new-check-gst', 'ac'))}`, 'Replaces a silent wait after sign-up. The four checks are listed before anything is asked. The email check already exists in the app: tap that row.'],
    ['new-check-gst', '1 · GST number', 'verification/gst', `${hd('GST')}${pad(steps(1), '<h2 class="big">What is your GST number?</h2>', fld('GST number', '27ABCFP1234K1Z5', '', '15 letters and numbers, on any bill you give a customer.'), btn('We do not have GST', 'new-check-nogst', 'tx'))}${foot(btn('Look it up', 'new-check-found', 'ac'))}`, 'Today GST is optional and only its format is checked. The look-up needs a paid GST service.'],
    ['new-check-found', '1 · Is this you?', 'verification/gst', `${hd('GST')}${pad(steps(1), '<h2 class="big">Is this your business?</h2>', c(row('', 'Registered name', '', '<span class="v">Poppy and Fig Foods LLP</span>') + row('', 'Shop name', '', '<span class="v">Poppy &amp; Fig</span>') + row('', 'Status', '', chip('Active', 'ok', 'check')) + row('', 'Since', '', '<span class="v">Mar 2022</span>'), 'flush'), c(row(ic('pin'), 'Registered address', '14 Hill Road, Bandra West, Mumbai 400050'), 'flush'))}${foot(btn('Yes, this is us', 'new-check-place', 'ac'), btn('No, change the number', 'new-check-gst', 'tx'))}`, 'Nothing to type. A name that does not match, or a cancelled GST, goes to a person and is not refused on its own.'],
    ['new-check-nogst', '1 · No GST', 'verification/papers', `${hd('No GST')}${pad(steps(1), '<h2 class="big">That is fine. Pick one paper</h2><p class="sub">Many small brands are below the GST limit.</p>', c(['Udyam certificate|For small businesses', 'Shop licence|From your city or state', 'FSSAI licence|If you sell food', 'Company registration|LLP or private limited'].map((t) => { const [b, s] = t.split('|'); return row(ic('doc'), b, s, chev, 'new-check-place'); }).join(''), 'flush'), '<p class="hint">A clear phone photo is enough.</p>')}`, 'Without this route, real small brands would be locked out.'],
    ['new-check-place', '2 · Your place', 'verification/place', `${hd('Your place')}${pad(steps(2), '<h2 class="big">Where do you work from?</h2>', `<div class="c" data-one><button class="r chk on" style="padding-top:2px"><div class="g"><b>14 Hill Road, Bandra West</b><small>Same as your GST record</small></div><span class="bx" style="border-radius:50%">${I('check', 14, 3)}</span></button><button class="r chk" style="padding-bottom:2px"><div class="g"><b>Somewhere else</b><small>A shop, studio or home</small></div><span class="bx" style="border-radius:50%">${I('check', 14, 3)}</span></button></div>`, '<h3 class="lab">A photo of your place</h3>', c(`<div style="display:flex;gap:14px;align-items:center"><span class="ic" style="width:88px;height:88px;border-radius:18px">${I('img', 28)}</span><div><b>Board, counter or workspace</b><small>Your business name should be readable. Only our team sees it.</small></div></div>`), btn('Take a photo', '', 'li', 'img'))}${foot(btn('Continue', 'new-check-call', 'ac'))}`, 'The photo is what stops someone using another company\'s GST number.'],
    ['new-check-call', '3 · Pick a call time', 'verification/call', `${hd('Our call')}${pad(steps(3), '<h2 class="big">When can we call you?</h2><p class="sub">5 minutes, in Tamil, Hindi or English.</p>', '<h3 class="lab">Day</h3><div class="pick" data-one><button class="on"><b>Tomorrow</b></button><button><b>Thu 31 Dec</b></button><button><b>Sat 2 Jan</b></button></div>', '<h3 class="lab">Time</h3><div class="pick" data-one><button><b>10 to 12</b></button><button class="on"><b>12 to 3</b></button><button><b>3 to 6</b></button></div>', fld('Who should we ask for?', 'Sneha Kulkarni'), fld('Phone', '98765 43210'), '<p class="hint">We will ask what you sell and what you want creators to do. We never ask for an OTP, a password or money.</p>')}${foot(btn('Book the call', 'new-check-wait', 'ac'))}`, 'A chosen time means fewer missed calls for the team and less waiting for the brand.'],
    ['new-check-wait', 'While you wait', 'verification', `${hd('Get checked')}${pad('<h2 class="big">We call you tomorrow, 12 to 3</h2><p class="sub">Ask for a change any time before that.</p>', CHECKS(['Active, name matches', 'ok'], ['Photo with our team', 'wait'], ['hello@poppyandfig.example', 'ok'], ['30 Dec, 12 to 3', 'now']), '<h3 class="lab">You can do this now</h3>', c(row(pic('art/art-megaphone.webp'), 'Write your first campaign', 'It goes live once you are checked', chev, 'b-campaign-new') + row(pic('art/art-chat.webp'), 'Send a request', 'Creators will see "Not checked yet"', chev, 'b-search'), 'flush'))}${foot(btn('Change the time', 'new-check-call', 'li'))}`, 'Matches today\'s rules: requests are allowed while waiting, publishing a campaign is not.'],
    ['new-check-fix', 'Something needs fixing', 'verification', `${hd('Get checked')}${pad('<h2 class="big">One thing to fix</h2><p class="sub">The rest is done, you will not repeat it.</p>', c(`<div class="row" style="align-items:flex-start;gap:12px">${ic('shop', 'wait')}<div><b>We could not read the shop name</b><small>The photo is too dark. Please take it again in daylight, with the board in view.</small></div></div>`), CHECKS(['Active, name matches', 'ok'], ['Needs a new photo', 'wait'], ['hello@poppyandfig.example', 'ok'], ['We spoke on 30 Dec', 'ok']))}${foot(btn('Take the photo again', 'new-check-place', 'ac'), btn('Talk to us', 'b-support', 'tx'))}`, 'A reason and one button, instead of a plain rejection.'],
    ['new-check-done', 'Checked', 'verification', `${hd('')}${pad('<img class="art" style="width:190px;height:190px;margin-top:20px" src="../img/level-up/verified.webp" alt="">', '<h2 class="big mid">Poppy &amp; Fig is a checked business</h2><p class="sub mid">Creators now see the tick on your page, requests and campaigns.</p>', c(row(pic('art/art-megaphone.webp'), 'Post your first campaign', 'It can go live now', chev, 'b-campaign-new') + row(pic('art/art-camera.webp'), 'See what creators see', '', chev, 'new-trust-brand'), 'flush'), '<p class="hint mid">We look at your GST record again every 6 months.</p>')}${foot(btn('Go to Home', 'b-home', 'ac'))}`, 'The tick is purple for businesses and blue for creators, so the two are never confused.'],
    ['new-check-admin', 'What our team sees', 'dashboard/admin/approvals', `<div class="adm"><div class="l"><h1>Business checks</h1><p class="hint" style="margin:4px 0 14px">5 waiting, 2 calls today</p>${[['Poppy &amp; Fig', 'Call today, 12 to 3', 'on', 'now'], ['Brightbox', 'Call today, 3 to 6', '', 'now'], ['Glowleaf Naturals', 'GST name does not match', '', 'wait'], ['Urban Loom', 'No GST, Udyam sent', '', 'wait'], ['Kaapi House', 'New photo sent', '', 'wait']].map(([b, s, on, k]) => `<div class="q ${on} row" style="gap:12px">${ic(k === 'now' ? 'call' : 'doc', k)}<div><b>${b}</b><small class="hint">${s}</small></div></div>`).join('')}</div>
<div><div class="row bt" style="margin-bottom:18px"><div><h1>Poppy &amp; Fig</h1><p class="hint">Joined 28 Dec 2026 · poppyandfig.example</p></div>${chip('Waiting for our call', 'ac', 'call')}</div>
${c(`<h2>What they told us, next to the GST record</h2><table><tr><th></th><th>They said</th><th>GST record</th><th></th></tr>${[['Name', 'Poppy &amp; Fig', 'Poppy and Fig Foods LLP', 1], ['Status', '', 'Active since Mar 2022', 1], ['Address', '14 Hill Road, Bandra West', '14 Hill Road, Bandra West 400050', 1], ['Sells', 'Food and drink', 'Restaurant service', 1], ['Email', 'hello@poppyandfig.example', 'Same as their website', 1]].map(([a, b, d]) => `<tr><td>${a}</td><td>${b || 'Not asked'}</td><td>${d}</td><td>${chip('Matches', 'ok', 'check')}</td></tr>`).join('')}</table>`)}
<div style="height:16px"></div>${c(`<h2>Photo of their place</h2><div class="row" style="gap:16px"><img src="../img/rl2.jpg" alt="" style="width:220px;height:150px;border-radius:16px;object-fit:cover"><div><p class="hint">Taken 29 Dec 2026, 11:04</p><div style="height:10px"></div><button class="chk on" data-sw><span class="bx">${I('check', 14, 3)}</span>Business name can be read</button><button class="chk on" data-sw><span class="bx">${I('check', 14, 3)}</span>Looks like the business they describe</button></div></div>`)}</div>
<div class="rr"><h1>The call</h1>${c(`<b>Sneha Kulkarni</b><small>98765 43210 · English or Hindi</small><div style="height:12px"></div>${btn('Call now', '', '', 'call')}`)}<h2 style="margin:6px 0 -6px">Ask</h2><div>${['What do you sell, and where?', 'What is your role there?', 'What do you want creators to do?', 'How will you pay them?', 'Read back the last 4 of the GST number'].map((q, i) => `<button class="chk ${i < 2 ? 'on' : ''}" data-sw><span class="bx">${I('check', 14, 3)}</span>${q}</button>`).join('')}</div>${fld('Notes, only for our team', '', 'What did they say?')}<div style="flex:1"></div>${btn('Approve', 'new-check-done', 'ac')}${btn('Ask for one fix', 'new-check-fix', 'li')}${btn('Reject with a reason', '', 'tx')}</div></div>`, 'Everything for the call in one place. Approve should stay off until the GST, place and call are each marked, and every decision is kept in the audit log.', true],
  ] },
];

const folioDoc = (title, p) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${p.first} ${p.last}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Archivo:wdth,wght@62..125,400..900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../folio.css">
${{ links: '<link rel="stylesheet" href="../folio-links.css">', gallery: '<link rel="stylesheet" href="../folio-gallery.css">\n<script src="../folio-scroll.js" defer></script>\n<script src="../folio-gallery.js" defer></script>', story: '<link rel="stylesheet" href="../folio-story.css">\n<script src="../folio-story.js" defer></script>' }[p.kind] ?? '<script src="../folio-scroll.js" defer></script>\n<script src="../folio.js" defer></script>'}
<script src="../screen.js" defer></script>
</head>
<body style="--hot:${p.hot};--dk:${p.dk};--glow:${p.glow}">
${renderDesign(p.kind, p, ART).replace(/<(h2|h3|p|b|small)(?=[ >])/g, '<$1 dir="auto"')}
</body>
</html>
`;
const doc = (id, title, html, brand) => html.site ? folioDoc(title, html.site) : `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800${{ 'new-page-cover': '&family=Bodoni+Moda:opsz,wght@6..96,500', 'new-page-bento': '&family=Archivo:wdth,wght@62..125,400..800', 'new-page-post': '&family=Young+Serif' }[id] ?? ''}&display=swap" rel="stylesheet">
<link rel="stylesheet" href="../pages.css">
<script src="../pages-screen.js" defer></script>
<script src="../screen.js" defer></script>
</head>
<body${brand ? ' class="brand"' : ''}>
${html.replace(/<(h1|h2|h3|p|b|small|blockquote)(?=[ >])/g, '<$1 dir="auto"')}
</body>
</html>
`;
const dir = path.join(OUT, 'screens');
for (const f of fs.readdirSync(dir)) if (f.startsWith('new-')) fs.rmSync(path.join(dir, f));
for (const f of FLOWS) for (const [id, title, , html] of f.screens) fs.writeFileSync(path.join(dir, `${id}.html`), doc(id, title.replace('&', '&amp;'), html, f.role === 'brand' && id !== 'new-check-admin'));
fs.writeFileSync(path.join(OUT, 'pages.js'), `// Written by scripts/prototype-pages.mjs. New ideas, not in the app yet; shown before the captured flows.\nwindow.FLOWS.unshift(...${JSON.stringify(FLOWS.map((f) => ({ id: f.id, name: f.name, role: f.role, section: f.section, idea: true, screens: f.screens.map(([id, title, where, , why, wide]) => ({ id, title, path: `/${where}`, why, ...(wide && { wide }) })) })), null, 1)});\n`);
console.log(FLOWS.reduce((n, f) => n + f.screens.length, 0), 'screens');

// ── The app's own previews, for the screens capture-prototype.mjs takes ──
const app = path.join(OUT, '../../../apps/mobile/lib/page-designs');
const { outputFiles } = await build({ stdin: { contents: "export * from './document'; export { PICTURES } from './runtime';", resolveDir: app, loader: 'ts' }, bundle: true, format: 'esm', write: false, logLevel: 'error' });
const { designDocument, exampleCreator, PICTURES } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const ours = (html) => Object.entries(PICTURES).reduce((h, [k, data]) => h.replaceAll(data, picAt(k)), html).replaceAll('https://art.test/level-up/', '../img/level-up/').replaceAll('https://art.test/influet_logo.png', '../art/logo-mark.png')
  .replace(/https:\/\/art\.test\/(\w+)-logo\.png/g, (_, n) => `../art/social-${n.toLowerCase()}.png`);
for (const k of ['studio', 'cover', 'bento', 'night', 'post', 'story', 'gallery', 'spotlight']) {
  const write = (name, markedFor) => fs.writeFileSync(path.join(OUT, 'screens', `design-${name}.html`), ours(designDocument(k, exampleCreator(), { base: 'https://art.test', markedFor })));
  write(k, 'arjunnair');
  write(`${k}-mine`, null);
}
