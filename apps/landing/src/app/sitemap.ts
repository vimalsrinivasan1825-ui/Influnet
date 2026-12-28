import type { MetadataRoute } from 'next';
import { POSTS } from '@/lib/blog-data';
import { SITE_URL } from '@/lib/site';

// Marketing pages and articles. Creator profiles are served by the app, not here.
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ['', '/creators', '/business', '/nodm', '/blog', '/app', '/terms', '/privacy', '/refunds'];
  return [
    ...pages.map((path) => ({ url: `${SITE_URL}${path}` })),
    ...POSTS.map((p) => ({ url: `${SITE_URL}/blog/${p.slug}`, lastModified: p.date })),
  ];
}
