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
  section?: 'jobs' | 'gta' | 'employers' | 'locations' | 'categories' | 'saved';
  ogType?: 'website' | 'article';
  bodyClass?: string;
}

export interface Shell { assets: string }

const NAV: [NonNullable<PageMeta['section']>, string, string][] = [
  ['jobs', '/jobs/', 'Jobs'],
  ['gta', '/gta/', 'GTA'],
  ['employers', '/employers/', 'Employers'],
  ['locations', '/locations/', 'Locations'],
  ['categories', '/categories/', 'Categories'],
];

/** The path the site sits under ('' at the root of a domain). Browser scripts read it from <html data-base>. */
const basePath = (siteUrl: string) => new URL(siteUrl).pathname.replace(/\/+$/, '');

export function page(model: Model, shell: Shell, meta: PageMeta, body: Safe): string {
  const url = model.siteUrl + (meta.canonical ?? meta.path);
  const fullTitle = meta.path === '/' ? meta.title : `${meta.title} · ${model.siteName}`;
  const collected = model.employers.filter((employer) => employer.adapter !== 'link-only').length;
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
<meta name="theme-color" content="#0c0c0e">
<meta name="author" content="${model.owner.name}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
${meta.feed ? html`<link rel="alternate" type="application/rss+xml" title="${meta.feed.title}" href="${meta.feed.path}">` : ''}
<link rel="preload" href="/fonts/geist-sans-1.9.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${shell.assets}/styles.css">
<script type="module" src="${shell.assets}/client/app.js"></script>
${(meta.scripts ?? []).map((src) => html`<script type="module" src="${shell.assets}/${src}"></script>`)}
${meta.structured ?? []}
</head>
<body${meta.bodyClass ? raw(` class="${meta.bodyClass}"`) : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header">
<div class="wrap header-row">
<p class="brand"><a class="brand-site" href="/">public jobs</a> <span class="brand-by">by</span> <a class="brand-home" href="${model.owner.url}/">mesh rahman</a></p>
<nav class="nav" aria-label="Main">
${NAV.map(([id, href, label]) => html`<a href="${href}"${meta.section === id ? raw(' aria-current="page"') : ''}>${label}</a>`)}
</nav>
<a class="nav-saved" href="/saved/"${meta.section === 'saved' ? raw(' aria-current="page"') : ''}>saved<span class="count" data-saved-count hidden></span></a>
<a class="nav-owner" href="${model.owner.url}/">meshrahman.com <span aria-hidden="true">↗</span></a>
</div>
</header>
<main id="main">
${body}
</main>
<footer class="site-footer">
<div class="wrap">
<div class="footer-grid">
<div class="footer-about">
<p>Public Jobs is built and run by <a href="${model.owner.url}/">${model.owner.name}</a>, an engineer in Toronto. It reads the career sites of ${collected.toLocaleString('en-CA')} public employers in the GTA and southern Ontario four times a day and links to ${(model.employers.length - collected).toLocaleString('en-CA')} more. Every posting links back to the employer, so you apply there.</p>
<p>Independent. Not a government website, and not connected to any employer listed here.</p>
</div>
<nav class="footer-nav" aria-label="Footer">
<a href="/jobs/">All jobs</a><a href="/employers/">Employers</a><a href="/about/">About</a>
<a href="/new/">New this week</a><a href="/locations/">Locations</a><a href="/sources/">Sources</a>
<a href="/closing-soon/">Closing soon</a><a href="/categories/">Categories</a><a href="/privacy/">Privacy</a>
<a href="/students/">Students &amp; co-op</a><a href="/sectors/">Sectors</a><a href="/terms/">Terms</a>
<a href="/gta/">Jobs in the GTA</a><a href="/saved/">Saved jobs</a><a href="/feeds/">RSS feeds</a>
</nav>
<nav class="footer-owner" aria-label="More from ${model.owner.name}">
<a class="footer-owner-home" href="${model.owner.url}/">meshrahman.com <span aria-hidden="true">↗</span></a>
<a href="${model.owner.story}">Why I built this</a>
<a href="${model.owner.url}/projects/">My other projects</a>
<a href="${model.owner.url}/essays/">Essays</a>
<a href="${model.contactUrl}">Contact me</a>
</nav>
</div>
<p class="dialup" data-dialup hidden><span aria-hidden="true">▸ CONNECTED 56.0 kbps · </span><span data-dialup-line></span></p>
</div>
</footer>
</body>
</html>
`.value;
}
