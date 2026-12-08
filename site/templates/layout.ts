// Page shell: <head>, header, footer.

import { html, raw, type Safe } from '../html.ts';
import type { Model } from '../model.ts';

export interface PageMeta {
  /** Site path, starting and ending with "/". */
  path: string;
  title: string;
  description: string;
  /** Keep the page out of search results (thin or personal pages). */
  noindex?: boolean;
  /** Canonical path when it differs from `path`. */
  canonical?: string;
  /** RSS feed for this page. */
  feed?: { path: string; title: string };
  /** JSON-LD blocks. */
  structured?: Safe[];
  /** Extra module scripts (paths under the assets directory). */
  scripts?: string[];
  /** Marks the current section in the main navigation. */
  section?: 'jobs' | 'employers' | 'locations' | 'categories' | 'saved';
  ogType?: 'website' | 'article';
  bodyClass?: string;
}

export interface Shell { assets: string }

const NAV: [NonNullable<PageMeta['section']>, string, string][] = [
  ['jobs', '/jobs/', 'Jobs'],
  ['employers', '/employers/', 'Employers'],
  ['locations', '/locations/', 'Locations'],
  ['categories', '/categories/', 'Categories'],
];

export const LOGO = raw(
  '<svg class="logo-mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path d="M5 4h22M9 4v6M23 4v6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><rect x="4" y="10" width="24" height="15" rx="3.5" fill="currentColor"/><path d="M10 17.5l4 4 8-8" fill="none" stroke="var(--logo-tick,#fff)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
);

/** The path the site sits under ('' at the root of a domain). Browser scripts read it from <html data-base>. */
const basePath = (siteUrl: string) => new URL(siteUrl).pathname.replace(/\/+$/, '');

export function page(model: Model, shell: Shell, meta: PageMeta, body: Safe): string {
  const url = model.siteUrl + (meta.canonical ?? meta.path);
  const fullTitle = meta.path === '/' ? meta.title : `${meta.title} | ${model.siteName}`;
  return html`<!doctype html>
<html lang="en-CA"${raw(basePath(model.siteUrl) ? ` data-base="${basePath(model.siteUrl)}"` : '')}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fullTitle}</title>
<meta name="description" content="${meta.description}">
${meta.noindex ? raw('<meta name="robots" content="noindex,follow">') : html`<link rel="canonical" href="${url}">`}
<meta property="og:site_name" content="${model.siteName}">
<meta property="og:type" content="${meta.ogType ?? 'website'}">
<meta property="og:title" content="${meta.title}">
<meta property="og:description" content="${meta.description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${model.siteUrl}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="en_CA">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0d5c4d" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#101614" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
${meta.feed ? html`<link rel="alternate" type="application/rss+xml" title="${meta.feed.title}" href="${meta.feed.path}">` : ''}
<link rel="stylesheet" href="${shell.assets}/styles.css">
<script type="module" src="${shell.assets}/client/app.js"></script>
${(meta.scripts ?? []).map((src) => html`<script type="module" src="${shell.assets}/${src}"></script>`)}
${meta.structured ?? []}
</head>
<body${meta.bodyClass ? raw(` class="${meta.bodyClass}"`) : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
<div class="wrap header-row">
<a class="logo" href="/" aria-label="${model.siteName} — home">${LOGO}<span class="logo-text">Publicly <b>Hiring</b></span></a>
<nav class="nav" aria-label="Main">
${NAV.map(([id, href, label]) => html`<a href="${href}"${meta.section === id ? raw(' aria-current="page"') : ''}>${label}</a>`)}
<a class="nav-saved" href="/saved/"${meta.section === 'saved' ? raw(' aria-current="page"') : ''}>Saved<span class="count" data-saved-count hidden></span></a>
</nav>
</div>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
<div class="wrap footer-grid">
<div>
<p class="footer-brand">${LOGO}<span>Publicly <b>Hiring</b></span></p>
<p class="muted">Public-sector jobs across southern Ontario, collected from employers’ own career sites. Independent — not a government website, and not affiliated with any employer listed.</p>
</div>
<nav aria-label="Browse">
<h2>Browse</h2>
<a href="/jobs/">All jobs</a><a href="/new/">New this week</a><a href="/closing-soon/">Closing soon</a><a href="/students/">Students &amp; co-op</a><a href="/sectors/">Sectors</a>
</nav>
<nav aria-label="Directory">
<h2>Directory</h2>
<a href="/employers/">Employers</a><a href="/locations/">Locations</a><a href="/categories/">Categories</a><a href="/sources/">Sources &amp; status</a><a href="/feeds/">Feeds</a>
</nav>
<nav aria-label="About">
<h2>About</h2>
<a href="/about/">About</a><a href="/about/#employers">For employers</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a>
</nav>
</div>
</footer>
</body>
</html>
`.value;
}
