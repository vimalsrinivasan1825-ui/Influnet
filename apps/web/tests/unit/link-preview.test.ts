/** Reading a creator's link: what is taken from the page, and what may never be opened. */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fetchLinkPreview, fetchableUrl, isPublicAddress, readPreview } from '@/lib/link-preview';

describe('addresses our server may open', () => {
  it('refuses private, local and cloud-internal ones', () => {
    for (const ip of [
      '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '168.63.129.16', '224.0.0.1',
      '::', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:a00:1', '64:ff9b::a00:1', '2002:a00:1::', '2001:0:1::', '2001::1', '2001:db8::1', 'nonsense', '',
    ]) expect(isPublicAddress(ip), ip).toBe(false);
  });

  it('allows ordinary public ones', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '2404:6800:4007:80e::200e', '2001:4860:4860::8888']) {
      expect(isPublicAddress(ip), ip).toBe(true);
    }
  });

  it('refuses odd ports, sign-in parts, numbers and other kinds of address', () => {
    for (const url of ['http://a.in:8080', 'https://u:p@a.in', 'http://127.0.0.1', 'http://2130706433', 'http://[::1]', 'http://localhost', 'file:///etc/passwd', 'ftp://a.in', '//']) {
      expect(fetchableUrl(url), url).toBeNull();
    }
    expect(fetchableUrl('/x', 'https://a.in/b')?.toString()).toBe('https://a.in/x');
    expect(fetchableUrl('//169.254.169.254/latest', 'https://a.in')).toBeNull();
  });
});

describe('a name that points inside our network', () => {
  const hit = vi.fn();
  const server = http.createServer((_req, res) => { hit(); res.end('secret'); });
  beforeAll(() => new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)));
  afterAll(() => new Promise((ok) => server.close(ok)));

  it('is refused when connecting, not just by its name', async () => {
    const dns = await import('node:dns');
    const spy = vi.spyOn(dns.default, 'lookup').mockImplementation(((_h: string, _o: unknown, cb: (e: null, a: unknown) => void) =>
      cb(null, [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }])) as never);
    expect((server.address() as AddressInfo).port).toBeGreaterThan(0);
    expect(await fetchLinkPreview('http://looks-fine.in/')).toEqual({ title: null, description: null, image: null });
    expect(spy).toHaveBeenCalled();
    expect(hit).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('what is read from a page', () => {
  it('takes the og tags in any order and either quote', () => {
    expect(readPreview(`<title>Old</title><meta content="Bags &amp; more" property="og:title"><meta name='description' content='It&#39;s handmade'><meta property="og:image" content="/a.jpg?x=1&amp;y=2">`, 'https://shop.in/p/1')).toEqual({
      title: 'Bags & more', description: "It's handmade", image: 'https://shop.in/a.jpg?x=1&y=2',
    });
  });

  it('falls back to the page title, shortens long words, and copes with an empty page', () => {
    const page = readPreview(`<title>\n  My   shop </title><meta name="description" content="${'word '.repeat(80)}">`, 'https://a.in');
    expect(page.title).toBe('My shop');
    expect(page.description!.length).toBeLessThanOrEqual(120);
    expect(readPreview('', 'https://a.in')).toEqual({ title: null, description: null, image: null });
  });

  it('never returns a picture on a private or odd address', () => {
    for (const src of ['http://127.0.0.1/a.png', 'data:image/png;base64,x', 'javascript:1', 'http://localhost/a']) {
      expect(readPreview(`<meta property="og:image" content="${src}">`, 'https://a.in').image, src).toBeNull();
    }
  });
});
