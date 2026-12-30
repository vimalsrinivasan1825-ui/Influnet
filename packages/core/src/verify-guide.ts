/**
 * "How to verify", drawn to look like a screen recording: the person's own phone
 * (iPhone or Android), Influnet and Instagram at true size, with a camera that
 * moves in on each tap and out again.
 *
 * One page of HTML for everyone: a web view in the app, a frame on the website. It
 * loads nothing it cannot do without (the font and pictures are optional) and has
 * nothing to open. The Instagram screens are drawn, not copied: when Instagram
 * moves a button, change it here and the app gets it with the next update.
 *
 * Pure function of time: `draw(t)` paints any moment, so pausing and jumping to a
 * step are the same code as playing.
 */
import { BIO_LINE } from './social-ownership';

export type GuidePhone = 'ios' | 'android';

export interface VerifyGuideInput {
  phone: GuidePhone;
  dark?: boolean;
  handle?: string | null;
  name?: string | null;
  /** Full link, with https. */
  link: string;
  /** https or data: picture. Anything else is left out. */
  avatarUrl?: string | null;
  followers?: number | null;
  /** Where /instagram-logo.png and friends live. Pictures are optional. */
  base?: string;
}

export const VERIFY_GUIDE_STEPS = [
  'Copy your link',
  'Open Instagram and tap Edit profile',
  'Tap Links',
  'Tap Add external link',
  'Paste your link and save',
  'Come back and tap verify',
] as const;

const esc = (s: string) => s.replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : n.toLocaleString('en-IN');

const svg = (d: string, size = 24, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const I = {
  back: '<path d="M15 4l-8 8 8 8"/>',
  arrow: '<path d="M20 12H4m7-7l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 013 13.500v-9A1.500 1.500 0 014.500 3h9A1.500 1.500 0 0115 4.500V5"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  link: '<path d="M10 14a4.500 4.500 0 006.400 0l3-3A4.500 4.500 0 0013 4.600l-1 1M14 10a4.500 4.500 0 00-6.400 0l-3 3A4.500 4.500 0 0011 19.400l1-1"/>',
  home: '<path d="M4 10.500L12 4l8 6.500V20h-5.500v-5.500h-5V20H4z"/>',
  reels: '<rect x="3.500" y="3.500" width="17" height="17" rx="4.500"/><path d="M10.200 9v6l5-3z"/>',
  send: '<path d="M21 3L10.500 13.500M21 3l-6.500 18-4-7.500L3 9.500z"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>',
  grid: '<path d="M4 4h16v16H4zM9.300 4v16M14.700 4v16M4 9.300h16M4 14.700h16"/>',
  tag: '<path d="M4 6h4l4-3 4 3h4v14H4z"/><circle cx="12" cy="11.500" r="2.200"/><path d="M8 17.500c.6-2 2-3 4-3s3.400 1 4 3"/>',
  person: '<circle cx="12" cy="8.500" r="3.700"/><path d="M4.500 20c.9-3.600 3.700-5.400 7.500-5.400s6.600 1.800 7.500 5.400"/>',
};
const IG_MARK = (size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true"><defs><radialGradient id="ig" cx=".28" cy="1.050" r="1.200"><stop offset="0" stop-color="#ffd76b"/><stop offset=".25" stop-color="#fa8a34"/><stop offset=".5" stop-color="#e8306f"/><stop offset=".75" stop-color="#b52fb8"/><stop offset="1" stop-color="#5a4fe0"/></radialGradient></defs><rect width="48" height="48" rx="11" fill="url(#ig)"/><rect x="9.500" y="9.500" width="29" height="29" rx="8.500" fill="none" stroke="#fff" stroke-width="3.200"/><circle cx="24" cy="24" r="7" fill="none" stroke="#fff" stroke-width="3.200"/><circle cx="32.300" cy="15.700" r="2" fill="#fff"/></svg>`;

/** [name, screen, how it comes in, ms, look at, tap, step] */
type Beat = [string, string, 'none' | 'push' | 'pop' | 'app', number, string | null, string | null, number];

export const verifyGuideBeats = (phone: GuidePhone): Beat[] => [
  ['start', 'inf', 'none', 1300, null, null, 0],
  ['copy', 'inf', 'none', 2500, 'copy', 'copy', 0],
  ['copied', 'inf', 'none', 1100, 'copy', null, 0],
  ['open', 'inf', 'none', 2100, 'open', 'open', 1],
  ['profile', 'igp', 'app', 1500, null, null, 1],
  ['edit', 'igp', 'none', 2300, 'edit', 'edit', 1],
  ['form', 'ige', 'push', 1300, null, null, 2],
  ['links', 'ige', 'none', 2300, 'links', 'links', 2],
  ['list', 'igl', 'push', 1000, null, null, 3],
  ['add', 'igl', 'none', 2200, 'add', 'add', 3],
  ['blank', 'igu', 'push', 1000, null, null, 4],
  ['field', 'igu', 'none', 2000, 'url', 'url', 4],
  ['paste', 'igu', 'none', 2300, 'pasteb', 'pasteb', 4],
  ['pasted', 'igu', 'none', 1900, null, null, 4],
  ['done', 'igu', 'none', 2100, 'done', 'done', 4],
  ['saved', 'igl', 'pop', 1900, 'mylink', null, 4],
  ...((phone === 'ios'
    ? [['back', 'igl', 'none', 2200, 'crumb', 'crumb', 5]]
    : [['recent', 'rec', 'app', 2300, null, 'infcard', 5]]) as Beat[]),
  ['return', 'inf', 'app', 1100, null, null, 5],
  ['verify', 'inf', 'none', 2300, 'verify', 'verify', 5],
  ['checking', 'inf', 'none', 1300, 'verify', null, 5],
  ['ok', 'ok', 'app', 3400, null, null, 5],
];

/** Where each step begins, in ms, and how long the whole thing is. */
export function verifyGuideTimes(phone: GuidePhone) {
  const starts: number[] = [];
  let at = 0;
  for (const b of verifyGuideBeats(phone)) {
    starts[b[6]] ??= at;
    at += b[3];
  }
  return { starts, total: at };
}

export function verifyGuideHtml(input: VerifyGuideInput): string {
  const ios = input.phone === 'ios';
  const W = ios ? 390 : 412;
  const H = ios ? 844 : 892;
  const handle = esc((input.handle ?? '').trim().replace(/^@/, '') || 'yourname');
  const name = esc((input.name ?? '').trim() || 'Your name');
  const url = esc(input.link);
  const shown = esc(input.link.replace(/^https?:\/\//, ''));
  const base = esc((input.base ?? '').replace(/\/$/, ''));
  const face = /^(https:\/\/|data:image\/)/.test(input.avatarUrl ?? '') ? esc(input.avatarUrl!) : '';
  const avatar = (size: number) =>
    `<span class="av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px">${name.charAt(0) === '&' ? '' : name.charAt(0).toUpperCase()}${face ? `<img src="${face}" alt="" onerror="this.remove()">` : ''}</span>`;
  const followers = compact(input.followers ?? 1248);

  const signal = '<svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect y="8" width="3" height="4" rx=".8"/><rect x="5" y="5.500" width="3" height="6.500" rx=".8"/><rect x="10" y="3" width="3" height="9" rx=".8"/><rect x="15" width="3" height="12" rx=".8"/></svg>';
  const wifi = '<svg width="17" height="12" viewBox="0 0 17 12" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round"><path d="M1.300 4.300a10.300 10.300 0 0114.400 0M3.800 7a6.700 6.700 0 019.400 0"/><circle cx="8.500" cy="10" r=".9" fill="currentColor"/></svg>';
  const battery = '<svg width="27" height="13" viewBox="0 0 27 13" fill="none"><rect x=".5" y=".5" width="22" height="12" rx="3.600" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="17" height="9" rx="2.200" fill="currentColor"/><path d="M24.200 4.500v4c.9-.3 1.400-1.100 1.400-2s-.5-1.700-1.400-2z" fill="currentColor" opacity=".5"/></svg>';
  // Opened from another app, an iPhone puts the way back up here.
  const status = (crumb = false) =>
    ios
      ? `<div class="status"><b${crumb ? ' class="t2"' : ''}>9:41</b>${crumb ? '<span class="crumb" id="crumb"><i></i>Influnet</span>' : ''}<span>${signal}${wifi}${battery}</span></div>`
      : `<div class="status"><b>9:41</b><span>${wifi}${signal}<svg width="9" height="15" viewBox="0 0 9 15" fill="currentColor"><rect x="2.700" width="3.600" height="2" rx=".7"/><rect y="1.500" width="9" height="13.500" rx="2"/></svg></span></div>`;
  const bar = (title: string, left: string, right = '') =>
    ios
      ? `<div class="bar"><span class="l">${left}</span><b>${title}</b><span class="r">${right}</span></div>`
      : `<div class="bar and"><span class="l">${left}</span><b>${title}</b><span class="r">${right}</span></div>`;
  const back = svg(ios ? I.back : I.arrow, 26);
  const row = (label: string, value: string, id = '', chevron = false) =>
    ios
      ? `<div class="row"${id ? ` id="${id}"` : ''}><span>${label}</span><em>${value}</em>${chevron ? svg(I.next, 17, 'class="chev"') : ''}</div>`
      : `<div class="box"${id ? ` id="${id}"` : ''}><small>${label}</small><em>${value}</em></div>`;
  const tabs = `<div class="tabs">${[I.home, I.reels, I.send, I.search].map((d) => svg(d, 26)).join('')}${avatar(27)}</div>`;
  const pics = ['makeup', 'travel', 'food', 'camera', 'home', 'plane', 'fitness', 'gift', 'bag'];
  const grid = pics.map((p, i) => `<div class="pic p${i % 5}">${base ? `<img src="${base}/campaigns/${p}.webp" alt="" onerror="this.remove()">` : ''}</div>`).join('');
  const copyRow = (id: string, label: string, lines: string[], on = '') =>
    `<p class="cl">${label}</p><div class="cp"${id ? ` id="${id}"` : ''}><div>${lines.map((l) => `<span>${l}</span>`).join('')}</div>${on ? `<b data-off="copied-420">${svg(I.copy, 16)}Copy</b><b class="ok" data-on="copied-420:open+1700">${svg(I.check, 16)}Copied</b>` : `<b>${svg(I.copy, 16)}Copy</b>`}</div>`;

  const screens = `
<section class="s inf" data-s="inf">${status()}${bar('Verify Instagram', back)}
 <div class="in"><div class="idc">${avatar(44)}<div><b>${name}</b><small>@${handle}</small></div>${IG_MARK(28)}</div>
  <div class="card"><h4>Step 1: copy your bio text and link</h4>${copyRow('', 'For your bio: text and link', [esc(BIO_LINE), shown])}${copyRow('copy', 'For your Instagram links: link only', [shown], 'y')}</div>
  <div class="card"><h4>Step 2: add them to your Instagram</h4><div class="btn w" id="open">${svg(I.out, 17)}Open Instagram</div></div>
  <div class="card"><h4>Step 3: come back here</h4><div class="btn" id="verify"><span data-off="verify+1950">I've added the link</span><span class="spin" data-on="verify+1950:ok+400"></span></div></div></div></section>
<section class="s ig" data-s="igp">${status(ios)}
 <div class="igh">${svg(I.plus, 28)}<b>${handle}${svg(I.down, 16)}</b>${svg(I.menu, 27)}</div>
 <div class="ph">${avatar(86)}<div class="st"><strong>${name}</strong><div><span><b>9</b>posts</span><span><b>${followers}</b>followers</span><span><b>312</b>following</span></div></div></div>
 <div class="bio">Creator<br>New reels every week</div>
 <div class="two"><div id="edit">Edit profile</div><div>Share profile</div></div>
 <div class="gt">${svg(I.grid, 24, 'class="on"')}${svg(I.reels, 24)}${svg(I.tag, 24)}</div><div class="grid">${grid}</div>${tabs}</section>
<section class="s ig" data-s="ige">${status(ios)}${bar('Edit profile', back)}
 <div class="pp">${avatar(84)}<u>Edit picture or avatar</u></div>
 <div class="rows">${row('Name', name)}${row('Username', handle)}${row('Pronouns', ios ? '<i>Pronouns</i>' : '')}${row('Bio', 'New reels every week')}${row('Links', ios ? '<i>Add links</i>' : 'Add links', 'links', true)}${row('Banners', ios ? '<i>1</i>' : '1', '', true)}${row('Gender', 'Prefer not to say', '', true)}</div>
 <div class="more">Switch to professional account</div><div class="more">Personal information settings</div></section>
<section class="s ig" data-s="igl">${status(ios)}${bar('Links', back)}
 <div class="lk" id="add"><span class="ci">${svg(I.plus, 24)}</span><div><b>Add external link</b></div>${svg(I.next, 18, 'class="chev"')}</div>
 <div class="lk"><span class="ci">${svg(I.person, 24)}</span><div><b>Add Facebook profile</b></div>${svg(I.next, 18, 'class="chev"')}</div>
 <div class="lk" id="mylink" data-on="saved-200:end+0"><span class="ci">${svg(I.link, 22)}</span><div><b>Influnet</b><small>${shown}</small></div>${svg(I.menu, 20, 'class="chev"')}</div></section>
<section class="s ig" data-s="igu">${status(ios)}${bar('Add external link', back, `<span id="done" class="dn">${ios ? 'Done' : svg(I.check, 28)}</span>`)}
 <div class="fd" id="url"><small>URL</small><div class="ty"><span class="ph2" data-off="paste+1900">${ios ? 'URL' : ''}</span><span class="val" data-on="paste+1900:end+0">${url}</span><i class="caret" data-on="field+1600:done+1700"></i></div>
  <div class="pb" id="pasteb" data-on="paste-250:paste+1950">Paste</div></div>
 <div class="fd"><small>Title</small><div class="ty"><span class="ph2" data-off="pasted+600">${ios ? 'Title' : ''}</span><span class="val" data-on="pasted+600:end+0">Influnet</span></div></div>
 <div class="kb" data-kb="field+1650:done+1750">${['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((l, i) => `<div>${i === 2 ? '<b class="fn">⇧</b>' : ''}${[...l].map((k) => `<b>${k}</b>`).join('')}${i === 2 ? '<b class="fn">⌫</b>' : ''}</div>`).join('')}<div><b class="fn wide">123</b><b class="sp">space</b><b class="fn wide">return</b></div></div></section>
<section class="s rec" data-s="rec"><div class="cards"><div class="rc" id="infcard"><p>${base ? `<img src="${base}/influet_logo.png" alt="" onerror="this.remove()">` : ''}Influnet</p><div class="mini inf"><h4>Verify Instagram</h4><div class="card"></div><div class="card"></div><div class="btn">I've added the link</div></div></div><div class="rc"><p>${IG_MARK(26)}Instagram</p><div class="mini ig"><h4>Links</h4><div class="mk"></div><div class="mk"></div></div></div></div></section>
<section class="s inf okk" data-s="ok">${status()}<div class="done"><div class="ring"><div class="disc">${svg(I.check, 54, 'style="stroke-width:2.600"')}</div></div><h2>You're verified</h2><p>@${handle} is yours. Brands can find you now.</p><div class="idc">${avatar(44)}<div><b>${name}</b><small>@${handle} · ${followers} followers</small></div>${IG_MARK(28)}</div></div></section>`;

  const beats = verifyGuideBeats(input.phone);
  const dark = !!input.dark;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap">
<style>
:root{--bg:${dark ? '#000' : '#fff'};--tx:${dark ? '#f5f5f5' : '#0c1014'};--mu:${dark ? '#a8a8a8' : '#6a717a'};--ln:${dark ? '#262626' : '#e6e8eb'};--gr:${dark ? '#25282d' : '#f0f1f4'};--bl:${dark ? '#7a94ff' : '#4150f7'};
--sf:${dark ? '#111114' : '#f3f3f5'};--cd:${dark ? '#1c1c21' : '#fff'};--ct:${dark ? '#f4f4f6' : '#111114'};--cm:${dark ? '#9a9aa4' : '#6e6e79'};--hl:${dark ? 'rgba(255,255,255,.16)' : '#e2e2e8'};--pk:#d90b7c;--ok:${dark ? '#34c77b' : '#11805b'};--st:${dark ? '#1c1c21' : '#fbe3ef'};
--ig:${ios ? '-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui' : 'Roboto,system-ui'},"Segoe UI",Arial,sans-serif;--jk:"Plus Jakarta Sans",${ios ? '-apple-system' : 'Roboto'},system-ui,sans-serif}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
html,body{height:100%;overflow:hidden;background:transparent}body{display:flex;flex-direction:column;font-family:var(--jk);color:var(--ct)}
#stage{position:relative;flex:1;min-height:0;overflow:hidden;border-radius:28px;background:var(--st);isolation:isolate;cursor:pointer}
#rig{position:absolute;left:0;top:0;transform-origin:0 0;width:${W}px;height:${H}px;will-change:transform}
#dev{position:absolute;inset:0;border-radius:${ios ? 56 : 42}px;background:var(--bg);overflow:hidden;box-shadow:0 0 0 ${ios ? 3 : 2}px #55555c,0 0 0 ${ios ? 13 : 10}px #0d0d10,0 0 0 ${ios ? 15 : 12}px #3a3a40,0 40px 70px 8px rgba(30,5,20,.3)}
.isl{position:absolute;z-index:40;background:#000;left:50%;${ios ? 'top:11px;width:122px;height:36px;margin-left:-61px;border-radius:20px' : 'top:12px;width:22px;height:22px;margin-left:-11px;border-radius:50%'}}
.hb{position:absolute;z-index:40;left:50%;bottom:8px;width:${ios ? 138 : 110}px;height:${ios ? 5 : 4}px;margin-left:-${ios ? 69 : 55}px;border-radius:3px;background:${dark ? '#fff' : '#000'};opacity:${ios ? 1 : 0.55}}
.s{position:absolute;inset:0;overflow:hidden;visibility:hidden;background:var(--bg);color:var(--tx);font-family:var(--ig);will-change:transform,opacity}.inf{background:var(--sf);color:var(--ct);font-family:var(--jk)}
.status{height:${ios ? 56 : 46}px;padding:${ios ? '7px 30px 0 44px' : '0 20px 0 26px'};display:flex;align-items:center;justify-content:space-between;font-family:var(--ig);font-weight:600;font-size:${ios ? 17 : 14}px;position:relative}.status span{display:flex;align-items:center;gap:6px}.status b{font-weight:600}.status .t2{transform:translate(8px,-7px);font-size:15px}
.status .crumb{position:absolute;left:24px;bottom:-2px;font-size:13px;font-weight:500;gap:4px;padding:3px 8px;border-radius:8px}.crumb i{border:5px solid transparent;border-right:7px solid currentColor;border-left:0}
.bar{height:50px;display:flex;align-items:center;justify-content:center;position:relative;font-size:17px;border-bottom:1px solid transparent}.ig .bar{border-color:${ios ? 'var(--ln)' : 'transparent'}}.bar b{font-weight:700}.bar .l{position:absolute;left:12px;display:flex}.bar .r{position:absolute;right:8px}.bar.and{justify-content:flex-start;height:58px;padding-left:62px;font-size:20px}.bar.and .l{left:16px}.dn{display:block;padding:8px 10px;color:var(--bl);font-weight:700;font-size:17px;border-radius:10px;line-height:1.2}
.av{position:relative;display:inline-flex;flex:none;align-items:center;justify-content:center;border-radius:50%;overflow:hidden;font-weight:700;color:#fff;background:linear-gradient(140deg,#ff8ec4,#d90b7c 70%)}.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.in{padding:10px 20px;display:flex;flex-direction:column;gap:14px}.idc{display:flex;align-items:center;gap:12px;padding:12px 16px;border-radius:22px;background:var(--cd);text-align:left}.idc div{flex:1;min-width:0}.idc b{display:block;font-size:16px;font-weight:700}.idc small{font-size:13px;color:var(--cm)}
.card{background:var(--cd);border-radius:26px;padding:18px 16px;box-shadow:0 8px 22px rgba(17,17,20,.05)}.card h4{font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--cm);margin-bottom:12px}
.cl{font-size:13px;margin:12px 0 6px;color:var(--cm)}.cp{position:relative;display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--hl);border-radius:16px;font-size:14.500px;line-height:1.45}.cp div{flex:1;min-width:0}.cp div span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:64px}.cp>b{position:absolute;right:14px;top:50%;transform:translateY(-50%);display:flex;align-items:center;gap:6px;font-size:13px;color:var(--pk);background:var(--cd)}.cp>b.ok{color:var(--ok)}
.btn{position:relative;height:56px;border-radius:28px;display:flex;align-items:center;justify-content:center;gap:9px;background:var(--ct);color:var(--cd);font-weight:600;font-size:16px}.btn.w{background:var(--cd);color:var(--ct);border:1.500px solid var(--hl)}.spin{position:absolute;width:22px;height:22px;border-radius:50%;border:2.500px solid var(--cm);border-top-color:var(--cd)}
.igh{height:50px;padding:0 16px;display:flex;align-items:center;justify-content:space-between;font-size:20px}.igh b{display:flex;align-items:center;gap:5px}
.ph{display:flex;gap:22px;align-items:center;padding:12px 16px 10px}.st strong{display:block;font-size:15px;font-weight:600;margin-bottom:8px}.st div{display:flex;gap:22px;font-size:14px}.st span b{display:block;font-size:16px}.bio{padding:0 16px;font-size:14.500px;line-height:1.4}
.two{display:flex;gap:7px;padding:16px 16px 18px}.two div{flex:1;height:36px;border-radius:9px;background:var(--gr);display:flex;align-items:center;justify-content:center;font-weight:600;font-size:14.500px}
.gt{display:flex;justify-content:space-around;height:46px;align-items:center;color:var(--mu)}.gt .on{color:var(--tx)}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}.pic{aspect-ratio:4/5;display:flex;align-items:center;justify-content:center}.pic img{width:74%}.p0{background:linear-gradient(160deg,#ffd9e8,#f6a5c6)}.p1{background:linear-gradient(160deg,#cfe6ff,#8bb9f0)}.p2{background:linear-gradient(160deg,#ffe9c4,#f5c372)}.p3{background:linear-gradient(160deg,#dcd4ff,#a998ee)}.p4{background:linear-gradient(160deg,#d3f2de,#8fd3ab)}
.tabs{position:absolute;left:0;right:0;bottom:0;height:${ios ? 82 : 74}px;padding:0 10px ${ios ? 28 : 20}px;background:var(--bg);border-top:1px solid var(--ln);display:flex;align-items:center;justify-content:space-around}.tabs .av{box-shadow:0 0 0 2px var(--bg),0 0 0 3.500px var(--tx)}
.pp{display:flex;flex-direction:column;align-items:center;gap:12px;padding:20px 0}.pp u{text-decoration:none;color:var(--bl);font-weight:600;font-size:14.500px}
.rows{${ios ? 'border-top:1px solid var(--ln)' : 'padding:0 16px;display:flex;flex-direction:column;gap:10px'}}.row{display:flex;align-items:center;height:49px;padding-left:16px;font-size:16px}.row span{width:108px;flex:none}.row em{font-style:normal;flex:1;height:49px;line-height:48px;border-bottom:1px solid var(--ln);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:36px}.row{position:relative}.chev{position:absolute;right:16px;color:var(--mu)}.row i{font-style:normal;color:var(--mu)}
.box{border:1px solid var(--ln);border-radius:14px;height:60px;padding:9px 14px;background:var(--bg)}.box small{display:block;font-size:12.500px;color:var(--mu);margin-bottom:2px}.box em{display:block;font-style:normal;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.more{padding:15px 16px;color:var(--bl);font-size:16px;border-bottom:1px solid var(--ln)}
.lk{position:relative;display:flex;align-items:center;gap:14px;padding:12px 16px;font-size:16px}.lk b{font-weight:${ios ? 500 : 400}}.lk small{display:block;color:var(--mu);font-size:14px;margin-top:2px}.ci{width:46px;height:46px;border-radius:50%;border:1px solid var(--ln);display:flex;align-items:center;justify-content:center}
.fd{position:relative;margin:${ios ? '0 16px' : '14px 16px 0'};${ios ? 'border-bottom:1px solid var(--ln);padding:14px 0 12px' : 'border:1px solid var(--ln);border-radius:14px;padding:10px 14px'}}.fd small{font-size:13px;color:var(--mu)}.ty{position:relative;height:26px;line-height:26px;font-size:17px;white-space:nowrap}.ty span{position:absolute;left:0;top:0;max-width:100%;overflow:hidden;text-overflow:ellipsis}.ph2{color:var(--mu)}.caret{position:absolute;left:0;top:3px;width:2px;height:20px;background:var(--bl)}
.pb{position:absolute;left:0;top:calc(100% + 8px);z-index:5;padding:11px 20px;border-radius:${ios ? 22 : 10}px;font-size:16px;font-weight:500;background:${dark ? '#3a3a3f' : '#fff'};color:var(--tx);box-shadow:0 6px 26px rgba(0,0,0,.24),0 0 0 1px rgba(0,0,0,.05)}
.kb{position:absolute;left:0;right:0;bottom:0;padding:10px 4px ${ios ? 40 : 34}px;background:${dark ? '#2a2a2d' : ios ? '#d3d6dc' : '#eceef2'}}.kb div{display:flex;justify-content:center;gap:6px;margin-bottom:11px}.kb b{width:33px;height:43px;border-radius:${ios ? 6 : 9}px;background:${dark ? '#58585c' : '#fff'};display:flex;align-items:center;justify-content:center;font-weight:400;font-size:22px;box-shadow:0 1px 0 rgba(0,0,0,${ios ? 0.28 : 0})}.kb .fn{width:44px;background:${dark ? '#3c3c40' : ios ? '#b3b8c2' : '#d8dce4'};font-size:16px}.kb .wide{width:88px}.kb .sp{flex:1;font-size:16px;max-width:190px}
.rec{background:linear-gradient(160deg,#f7bfd9,#9d8df0)}.cards{position:absolute;top:130px;left:46px;display:flex;gap:18px}.rc{width:290px}.rc p{display:flex;align-items:center;gap:8px;height:40px;font-weight:600;color:#1a1020;font-size:16px;font-family:var(--ig)}.rc p img{width:26px;height:26px;object-fit:contain}.mini{height:560px;border-radius:26px;padding:26px 16px;display:flex;flex-direction:column;gap:14px;background:var(--bg);box-shadow:0 18px 40px rgba(20,0,30,.25)}.mini.inf{background:var(--sf)}.mini h4{font-size:18px;text-align:center}.mini .card{height:120px}.mk{height:54px;border-radius:14px;background:var(--gr)}
.okk{background:linear-gradient(180deg,${dark ? '#3a1027' : '#ffd6ea'},var(--sf) 62%)}.done{padding:120px 24px 0;display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}.disc{width:112px;height:112px;border-radius:50%;background:var(--pk);color:#fff;display:flex;align-items:center;justify-content:center}.ring{border-radius:50%;padding:16px;background:rgba(217,11,124,.14)}.done h2{font-size:32px;font-weight:800;letter-spacing:-.03em;margin-top:12px}.done p{font-size:16px;color:var(--cm)}.done .idc{align-self:stretch;margin-top:20px}
#hl{position:absolute;z-index:45;border-radius:18px;box-shadow:0 0 0 3px var(--pk),0 0 0 9px rgba(217,11,124,.18);opacity:0}
#fg{position:absolute;z-index:50;left:-27px;top:-27px;width:54px;height:54px;border-radius:50%;background:rgba(90,90,100,.42);border:2.500px solid rgba(255,255,255,.95);box-shadow:0 4px 16px rgba(0,0,0,.35);opacity:0}
#rp{position:absolute;z-index:49;left:-27px;top:-27px;width:54px;height:54px;border-radius:50%;border:3px solid var(--pk);opacity:0}
#pl{position:absolute;z-index:60;left:50%;top:50%;width:76px;height:76px;margin:-38px;border:0;border-radius:50%;background:rgba(17,17,20,.72);color:#fff;display:none;align-items:center;justify-content:center;pointer-events:none}.paused #pl{display:flex}
#cap{padding:14px 4px 10px;min-height:74px}#cap small{display:block;font-size:13px;font-weight:600;color:var(--cm);margin-bottom:2px}#cap b{font-size:20px;line-height:1.25;letter-spacing:-.02em;font-weight:700}
#sg{display:flex;gap:5px}#sg button{flex:1;height:32px;border:0;background:none;cursor:pointer;display:flex;align-items:center}#sg span{display:block;width:100%;height:5px;border-radius:3px;background:var(--hl);overflow:hidden}#sg i{display:block;height:100%;width:100%;background:var(--pk);transform-origin:0 0;transform:scaleX(0);border-radius:3px}
</style></head><body>
<div id="stage" role="button" tabindex="0" aria-label="Guide. Tap to pause or play"><div id="rig"><div id="dev">${screens}<div class="isl"></div><div class="hb"></div><div id="hl"></div></div><div id="rp"></div><div id="fg"></div></div><button id="pl" tabindex="-1" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></button></div>
<div id="cap" aria-live="polite"><small></small><b></b></div><div id="sg"></div>
<script>(function(){
var B=${JSON.stringify(beats)},STEPS=${JSON.stringify(VERIFY_GUIDE_STEPS)},W=${W},H=${H},EDGE=${ios ? 15 : 12};
var $=function(i){return document.getElementById(i)},all=function(q){return [].slice.call(document.querySelectorAll(q))};
var at={},T=0,first=[];B.forEach(function(b){at[b[0]]=T;b.t=T;if(first[b[6]]===undefined)first[b[6]]=T;T+=b[3]});at.end=T+1;
function when(s){var m=/^([a-z]+)([+-]\\d+)$/.exec(s);return at[m[1]]+ +m[2]}
var ons=all('[data-on]').map(function(e){var p=e.getAttribute('data-on').split(':');return[e,when(p[0]),when(p[1])]});
var offs=all('[data-off]').map(function(e){return[e,when(e.getAttribute('data-off'))]});
var kb=document.querySelector('[data-kb]'),kp=kb.getAttribute('data-kb').split(':').map(when);
var S={};all('.s').forEach(function(e){S[e.getAttribute('data-s')]=e});
var clamp=function(n){return n<0?0:n>1?1:n},io=function(p){return p<.5?4*p*p*p:1-Math.pow(-2*p+2,3)/2},out=function(p){return 1-Math.pow(1-p,3)},mix=function(a,b,p){return a+(b-a)*p};
// Sizes are read from the page once, untouched by any movement (offset*, not getBoundingClientRect).
var R={};function rect(id){if(!id)return null;if(R[id])return R[id];var e=$(id),x=0,y=0,n=e;while(n&&n!==$('dev')){x+=n.offsetLeft;y+=n.offsetTop;n=n.offsetParent}return R[id]={x:x,y:y,w:e.offsetWidth,h:e.offsetHeight}}
var vw=0,vh=0;function size(){vw=$('stage').clientWidth;vh=$('stage').clientHeight;R={}}
function wide(){var s=Math.min((vh-28)/(H+EDGE*2),(vw-28)/(W+EDGE*2));return{s:s,x:(vw-W*s)/2,y:(vh-H*s)/2}}
function cam(id){var w=wide(),r=rect(id);if(!r)return w;var s=Math.max(w.s*1.15,Math.min(vw/(r.w+44),vh/(r.h+190),1.25));
 var fit=function(v,len,c){var o=v/2-c*s,L=(len+EDGE*2)*s;return L<=v?(v-len*s)/2:Math.min(EDGE*s+10,Math.max(v-(len+EDGE)*s-10,o))};return{s:s,x:fit(vw,W,r.x+r.w/2),y:fit(vh,H,r.y+r.h/2)}}
function show(e,o){e.style.visibility=o>0?'inherit':'hidden';e.style.opacity=o}
var lastStep=-1;
function draw(t){var i=B.length-1;while(i>0&&B[i].t>t)i--;var b=B[i],p=B[i-1]||b,d=t-b.t;
 var k=io(clamp(d/650)),c0=cam(p[4]),c1=cam(b[4]);$('rig').style.transform='translate3d('+mix(c0.x,c1.x,k)+'px,'+mix(c0.y,c1.y,k)+'px,0) scale('+mix(c0.s,c1.s,k)+')';
 var cur=S[b[1]],prev=S[p[1]],q=b[2]==='none'||cur===prev?1:out(clamp(d/420));
 for(var n in S){if(S[n]!==cur&&S[n]!==prev||q===1&&S[n]!==cur){S[n].style.visibility='hidden'}}
 cur.style.visibility='visible';cur.style.opacity=1;cur.style.transform='none';cur.style.zIndex=2;cur.style.borderRadius='0';
 if(q<1){prev.style.visibility='visible';prev.style.opacity=1;prev.style.transform='none';prev.style.zIndex=1;
  if(b[2]==='push'){cur.style.transform='translateX('+(1-q)*100+'%)';prev.style.transform='translateX('+-28*q+'%)'}
  else if(b[2]==='pop'){prev.style.zIndex=3;prev.style.transform='translateX('+q*100+'%)';cur.style.transform='translateX('+-28*(1-q)+'%)'}
  else{cur.style.transform='scale('+(.82+.18*q)+')';cur.style.opacity=clamp(q*1.6);cur.style.borderRadius=(1-q)*60+'px'}}
 ons.forEach(function(o){show(o[0],clamp(Math.min((t-o[1])/140,(o[2]-t)/140)))});
 offs.forEach(function(o){o[0].style.opacity=clamp((o[1]-t)/120)});
 all('.caret').forEach(function(e){if(Math.floor(t/520)%2)e.style.opacity=0;e.style.transform=t>at.paste+1900?'translateX('+Math.min(document.querySelector('#url .val').offsetWidth+1,W-40)+'px)':'none'});
 var up=out(clamp((t-kp[0])/300))*(1-out(clamp((t-kp[1])/260)));kb.style.transform='translateY('+(1-up)*102+'%)';
 all('.spin').forEach(function(e){e.style.transform='rotate('+t*.5+'deg)'});
 var fg=$('fg'),rp=$('rp'),hl=$('hl'),r=rect(b[5]);
 if(r){var hit=b[3]-420,mv=io(clamp((d-500)/(hit-750))),x=r.x+r.w*(r.w>200?.62:.5),y=r.y+r.h*(r.w>200?.55:.8),fx=mix(x+70,x,mv),fy=mix(y+190,y,mv),pr=clamp(1-Math.abs(d-hit)/170);
  fg.style.opacity=clamp((d-450)/200)*clamp((b[3]-d)/140);fg.style.transform='translate('+fx+'px,'+fy+'px) scale('+(1-.24*pr)+')';
  var w=clamp((d-hit)/400);rp.style.opacity=w>0?1-w:0;rp.style.transform='translate('+x+'px,'+y+'px) scale('+(1+w*1.3)+')';
  hl.style.left=r.x-3+'px';hl.style.top=r.y-3+'px';hl.style.width=r.w+6+'px';hl.style.height=r.h+6+'px';hl.style.borderRadius=Math.min(28,(r.h+6)/2)+'px';hl.style.opacity=clamp((d-550)/250)*clamp((b[3]-d)/160);
  var el=$(b[5]);el.style.transform=pr?'scale('+(1-.03*pr)+')':''}
 else{fg.style.opacity=rp.style.opacity=hl.style.opacity=0}
 var disc=document.querySelector('.ring');disc.style.transform=b[0]==='ok'?'scale('+mix(.3,1,(function(p){return 1+2.7*Math.pow(p-1,3)+1.7*Math.pow(p-1,2)})(clamp((d-250)/600)))+')':'none';
 if(b[6]!==lastStep){lastStep=b[6];document.querySelector('#cap small').textContent='Step '+(lastStep+1)+' of '+STEPS.length;document.querySelector('#cap b').textContent=STEPS[lastStep]}
 all('#sg i').forEach(function(e,n){var a=first[n],z=first[n+1]||T;e.style.transform='scaleX('+clamp((t-a)/(z-a))+')'})}
var t=0,last=0,play=!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
function state(){document.body.className=play?'':'paused'}
function loop(n){if(play&&last){t+=Math.min(n-last,64);if(t>=T)t=0;draw(t)}last=n;requestAnimationFrame(loop)}
STEPS.forEach(function(s,n){var e=document.createElement('button');e.setAttribute('aria-label','Step '+(n+1)+': '+s);e.innerHTML='<span><i></i></span>';e.onclick=function(){t=first[n]+1;draw(t)};$('sg').appendChild(e)});
var flip=function(){play=!play;state()};$('stage').onclick=flip;$('stage').onkeydown=function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();flip()}};
window.guide={draw:function(v){play=false;t=v;draw(v)},at:at,total:T};
size();state();draw(0);addEventListener('resize',function(){size();draw(t)});if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){size();draw(t)});requestAnimationFrame(loop)
})();</script></body></html>`;
}
