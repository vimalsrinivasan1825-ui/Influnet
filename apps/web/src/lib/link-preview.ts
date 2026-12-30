/**
 * What a creator's link says about itself: name, one line and picture, read from
 * the page's own og: tags.
 *
 * The address is typed by a user and fetched by our server, so it must never
 * reach anything inside our network. Every connection, redirects included, goes
 * through `publicLookup`, which refuses private addresses at the moment of
 * connecting. Checking the name first and fetching after would leave a gap in
 * which the name can start pointing somewhere else.
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { MAX_PROFILE_LINK_DESCRIPTION, MAX_PROFILE_LINK_TITLE } from '@influnet/core';

export interface LinkPreview {
  title: string | null;
  description: string | null;
  /** Where the page says its picture is. Not ours yet, so never save this. */
  image: string | null;
}

const EMPTY: LinkPreview = { title: null, description: null, image: null };
const TIMEOUT_MS = 6_000;
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

const blocked = new net.BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(ip, bits, 'ipv4');
// Azure answers its platform services on this one public-looking address.
blocked.addAddress('168.63.129.16', 'ipv4');

/** Public internet only. IPv6 must be ordinary global space that hides no IPv4 address. */
export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return false;
  const v6 = ip.toLowerCase();
  // 2000::/3 is the public range; 2001:0-1ff, 2001:db8 and 2002 carry tunnels or examples.
  return /^[23][0-9a-f]{3}:/.test(v6) && !/^(2002:|2001:(0{0,3}[0-9a-f]{0,2}|01[0-9a-f]{2}|0?db8):|2001::)/.test(v6);
}

const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, found) => {
    if (err) return callback(err, '', 0);
    const list = found as dns.LookupAddress[];
    if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
      return callback(Object.assign(new Error('address not allowed'), { code: 'EADDRNOTALLOWED' }), '', 0);
    }
    // Node asks for every address or for one, depending on how it connects.
    if (options.all) (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    else callback(null, list[0].address, list[0].family);
  });
};

/** http(s), a real name rather than a number, the usual port, no sign-in part. */
export function fetchableUrl(raw: string, base?: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  const ok = (url.protocol === 'https:' || url.protocol === 'http:') && !url.port && !url.username && !url.password
    && /\.[a-z][a-z0-9-]+$/i.test(url.hostname);
  return ok ? url : null;
}

type Answer = { redirect: string } | { html: string } | null;

function get(url: URL, signal: AbortSignal): Promise<Answer> {
  return new Promise((resolve) => {
    const req = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        lookup: publicLookup,
        signal,
        agent: false,
        headers: { 'user-agent': 'InflunetLinkPreview/1.0', accept: 'text/html', 'accept-encoding': 'identity' },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const stop = (answer: Answer) => { resolve(answer); res.destroy(); };
        if (status >= 300 && status < 400 && res.headers.location) return stop({ redirect: res.headers.location });
        if (status !== 200 || !/text\/html|xhtml/i.test(res.headers['content-type'] ?? '')) return stop(null);
        const parts: Buffer[] = [];
        let size = 0;
        const text = () => Buffer.concat(parts).toString('utf8');
        res.on('data', (part: Buffer) => {
          parts.push(part);
          size += part.length;
          // The tags sit in the head, so the rest of a long page is not needed.
          if (size >= MAX_BYTES) stop({ html: text() });
        });
        res.on('end', () => resolve({ html: text() }));
        res.on('error', () => resolve(null));
      },
    );
    req.on('error', () => resolve(null));
  });
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
const tidy = (s: string | undefined, max: number) => {
  const v = decode(s ?? '').replace(/\s+/g, ' ').trim();
  return !v ? null : v.length <= max ? v : `${v.slice(0, max - 1).trimEnd()}…`;
};

/** Reads the tags out of a page. `base` turns a picture's short address into a full one. */
export function readPreview(html: string, base: string): LinkPreview {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,2000}>/gi)) {
    const attr = (name: string) => {
      const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
      return m?.[1] ?? m?.[2];
    };
    const key = (attr('property') ?? attr('name'))?.toLowerCase();
    const content = attr('content');
    if (key && content && !meta.has(key)) meta.set(key, content);
  }
  const image = meta.get('og:image:secure_url') ?? meta.get('og:image') ?? meta.get('twitter:image');
  return {
    title: tidy(meta.get('og:title') ?? /<title[^>]{0,200}>([^<]{1,500})/i.exec(html)?.[1], MAX_PROFILE_LINK_TITLE),
    description: tidy(meta.get('og:description') ?? meta.get('description'), MAX_PROFILE_LINK_DESCRIPTION),
    image: image ? fetchableUrl(decode(image).trim(), base)?.toString() ?? null : null,
  };
}

/** Never throws: a page we cannot read just leaves the fields empty. */
export async function fetchLinkPreview(raw: string): Promise<LinkPreview> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = fetchableUrl(raw);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    const answer = await get(url, signal);
    if (!answer) return EMPTY;
    if ('html' in answer) return readPreview(answer.html, url.toString());
    url = fetchableUrl(answer.redirect, url.toString());
  }
  return EMPTY;
}
