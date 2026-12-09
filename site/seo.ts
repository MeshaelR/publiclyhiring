// Files for search engines and feed readers: sitemaps, RSS, robots.txt and the hosting headers file.

import { xml } from './html.ts';
import type { Model, SiteJob } from './model.ts';
import { formatDate, formatSalary } from './shared/text.js';

export interface SitemapEntry { path: string; lastmod?: string }

const SITEMAP_LIMIT = 10000;

function urlset(model: Model, entries: SitemapEntry[]): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    entries.map((entry) => `<url><loc>${xml(model.siteUrl + entry.path)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ''}</url>`).join('\n') +
    '\n</urlset>\n'
  );
}

/** A sitemap index plus one file for the browse pages and one per 10,000 postings. Only indexable pages are listed. */
export function sitemaps(model: Model, pages: SitemapEntry[], jobs: SitemapEntry[]): Map<string, string> {
  const files = new Map<string, string>();
  const sorted = (list: SitemapEntry[]) => [...list].sort((a, b) => a.path.localeCompare(b.path));
  files.set('/sitemaps/pages.xml', urlset(model, sorted(pages)));
  const ordered = sorted(jobs);
  for (let at = 0, n = 1; at < ordered.length; at += SITEMAP_LIMIT, n++) files.set(`/sitemaps/jobs-${n}.xml`, urlset(model, ordered.slice(at, at + SITEMAP_LIMIT)));
  const newest = (list: SitemapEntry[]) => list.reduce((max, entry) => (entry.lastmod && entry.lastmod > max ? entry.lastmod : max), '');
  const index =
    '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    [...files.keys()].map((path) => {
      const lastmod = path.includes('jobs-') ? newest(ordered) : newest(pages);
      return `<sitemap><loc>${xml(model.siteUrl + path)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</sitemap>`;
    }).join('\n') +
    '\n</sitemapindex>\n';
  files.set('/sitemap.xml', index);
  return files;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** RFC 822 date for noon UTC on a calendar day (a fixed hour keeps the feed byte-stable between builds). */
function rfc822(date: string): string {
  const d = new Date(date + 'T12:00:00Z');
  return `${DAYS[d.getUTCDay()]}, ${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} 12:00:00 GMT`;
}

export function rss(model: Model, feed: { path: string; title: string; jobs: SiteJob[] }, pagePath: string): string {
  const jobs = [...feed.jobs].sort((a, b) => b.firstSeen.localeCompare(a.firstSeen) || b.date.localeCompare(a.date) || a.path.localeCompare(b.path)).slice(0, 40);
  const items = jobs.map((job) => {
    const facts = [job.salary ? formatSalary(job.salary) : '', job.closesAt ? `Closes ${formatDate(job.closesAt)}` : ''].filter(Boolean).join(' · ');
    const summary = [facts, job.excerpt].filter(Boolean).join('. ');
    return (
      `<item><title>${xml(`${job.title}, ${job.employer.short ?? job.employer.name} (${job.place.name})`)}</title>` +
      `<link>${xml(model.siteUrl + job.path)}</link><guid isPermaLink="true">${xml(model.siteUrl + job.path)}</guid>` +
      `<pubDate>${rfc822(job.dateKnown ? job.date : job.firstSeen)}</pubDate><category>${xml(model.categories.find((c) => c.id === job.category)?.name ?? '')}</category>` +
      `<description>${xml(summary)}</description></item>`
    );
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>\n' +
    `<title>${xml(feed.title)}</title><link>${xml(model.siteUrl + pagePath)}</link>` +
    `<description>${xml(`${feed.title}: the newest postings, collected from employers’ own career sites.`)}</description><language>en-ca</language>` +
    `<atom:link href="${xml(model.siteUrl + feed.path)}" rel="self" type="application/rss+xml"/>\n` +
    items.join('\n') +
    '\n</channel></rss>\n'
  );
}

export function robotsTxt(model: Model): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${model.siteUrl}/sitemap.xml\n`;
}

/** Response headers, in the `_headers` format Cloudflare reads from the output folder. */
export function headersFile(): string {
  return [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Frame-Options: DENY',
    "  Content-Security-Policy: default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    '  Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=()',
    '',
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
    '/data/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '  X-Robots-Tag: noindex',
    '',
    '/feeds/*',
    '  X-Robots-Tag: noindex',
    '',
    '/fonts/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '  Access-Control-Allow-Origin: *',
    '',
    '/summary.json',
    '  Access-Control-Allow-Origin: *',
    '  Cache-Control: public, max-age=600',
    '  X-Robots-Tag: noindex',
    '',
  ].join('\n');
}

export function webManifest(model: Model): string {
  return JSON.stringify({
    name: model.siteName, short_name: model.siteName, start_url: '/', display: 'browser', background_color: '#0c0c0e', theme_color: '#0c0c0e',
    icons: [{ src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
  }, null, 1) + '\n';
}
