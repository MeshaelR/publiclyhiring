// Static site generator: reads ./data and sources/, writes the whole site to ./dist.
//   node site/build.ts [--data data] [--out dist] [--today YYYY-MM-DD]
// Environment: SITE_URL (default https://publicjobs.meshrahman.com), CONTACT_URL (default the meshrahman.com contact page).
// SITE_URL may include a path (https://name.github.io/publiclyhiring): every link in the site then starts with it.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { loadModel } from './model.ts';
import { buildSearchIndex } from './searchindex.ts';
import { headersFile, robotsTxt, rss, sitemaps, webManifest, type SitemapEntry } from './seo.ts';
import { jobPage } from './templates/job.ts';
import type { Shell } from './templates/layout.ts';
import * as pages from './templates/pages.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const started = Date.now();
const outDir = resolve(option('out', 'dist'));
const dataDir = resolve(option('data', 'data'));
const siteUrl = (process.env.SITE_URL || 'https://publicjobs.meshrahman.com').replace(/\/+$/, '');
/** Where the site sits under its address: '' at the root of a domain, '/publiclyhiring' on a GitHub Pages project site. */
const base = new URL(siteUrl).pathname.replace(/\/+$/, '');
const today = option('today', '');

const model = loadModel({ dataDir, siteUrl, today: today || undefined, contactUrl: process.env.CONTACT_URL || undefined });

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

let files = 0;
function write(path: string, content: string | Buffer): void {
  const target = join(outDir, path.endsWith('/') ? path + 'index.html' : path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, atBase(target, content));
  files++;
}

/** Templates write links from the root ("/jobs/"); under a base path they become "/publiclyhiring/jobs/". */
function atBase(target: string, content: string | Buffer): string | Buffer {
  if (!base || typeof content !== 'string') return content;
  if (target.endsWith('.html')) return content.replace(/(\s(?:href|src|action|data-index)=")\/(?!\/)/g, `$1${base}/`);
  if (target.endsWith('.webmanifest')) return content.replace(/"\/(?!\/)/g, `"${base}/`);
  return content;
}

// ------------------------------------------------------------------------------------------- assets
// Styles and scripts live under a folder named after their content, so they can be cached forever.

const assetFiles: [string, string][] = [
  ['styles.css', join(here, 'assets/styles.css')],
  ...readdirSync(join(here, 'client')).filter((name) => name.endsWith('.js')).sort().map((name): [string, string] => [`client/${name}`, join(here, 'client', name)]),
  ...readdirSync(join(here, 'shared')).filter((name) => name.endsWith('.js')).sort().map((name): [string, string] => [`shared/${name}`, join(here, 'shared', name)]),
];
const assetHash = createHash('sha256');
for (const [name, source] of assetFiles) assetHash.update(name).update(readFileSync(source));
const shell: Shell = { assets: `/assets/${assetHash.digest('hex').slice(0, 10)}` };
for (const [name, source] of assetFiles) write(`${shell.assets}/${name}`, readFileSync(source));

const staticDir = join(here, 'static');
if (existsSync(staticDir)) {
  for (const name of readdirSync(staticDir)) {
    cpSync(join(staticDir, name), join(outDir, name), { recursive: true });
    files += statSync(join(staticDir, name)).isDirectory() ? readdirSync(join(staticDir, name)).length : 1;
  }
}

// ------------------------------------------------------------------------------------- search index

const indexJson = buildSearchIndex(model);
const indexPath = `/data/index.${createHash('sha256').update(indexJson).digest('hex').slice(0, 10)}.json`;
write(indexPath, indexJson);

// -------------------------------------------------------------------------------------------- pages

const built: pages.Built[] = [];
const add = (page: pages.Built) => built.push(page);

add(pages.homePage(model, shell));
add(pages.searchPage(model, shell, indexPath));
add(pages.savedPage(model, shell, indexPath));
for (const page of pages.specialPages(model, shell)) add(page);
add(pages.employersIndex(model, shell));
add(pages.locationsIndex(model, shell));
add(pages.categoriesIndex(model, shell));
add(pages.sectorsIndex(model, shell));
add(pages.sourcesPage(model, shell));
add(pages.aboutPage(model, shell));
add(pages.privacyPage(model, shell));
add(pages.termsPage(model, shell));
add(pages.notFoundPage(model, shell));

for (const employer of model.employers) add(pages.employerPage(model, shell, employer));
for (const category of model.categories) add(pages.categoryPage(model, shell, category.id));
for (const sector of model.sectors) add(pages.sectorPage(model, shell, sector.id));
for (const region of model.regions) add(pages.regionPage(model, shell, region.id));
for (const area of model.areas) add(pages.areaPage(model, shell, area.id));

// A place gets a page when it has postings or is an employer's home town (so every link has somewhere to go).
const homeTowns = new Set(model.employers.map((employer) => employer.place));
let combos = 0;
for (const place of model.gaz.places) {
  if (!model.byPlace.has(place.id) && !homeTowns.has(place.id)) continue;
  add(pages.placePage(model, shell, place));
  for (const category of model.categories) {
    if (!pages.comboExists(model, place.id, category.id)) continue;
    add(pages.comboPage(model, shell, place, category.id));
    combos++;
  }
}

const jobEntries: SitemapEntry[] = [];
let stubs = 0;
for (const job of model.jobs) {
  const page = jobPage(model, shell, job);
  write(page.path, page.html);
  if (page.indexable) jobEntries.push({ path: page.path, lastmod: page.lastmod });
  else stubs++;
}

// -------------------------------------------------------------------------------------------- feeds

const feeds: { path: string; title: string }[] = [{ path: '/feeds/all.xml', title: 'Newest public-sector jobs · Public Jobs' }];
write('/feeds/all.xml', rss(model, { path: '/feeds/all.xml', title: 'Newest public-sector jobs · Public Jobs', jobs: model.jobs.filter((job) => job.dateKnown).slice(0, 40) }, '/'));
for (const page of built) {
  if (!page.feed) continue;
  write(page.feed.path, rss(model, page.feed, page.path));
  feeds.push({ path: page.feed.path, title: page.feed.title });
}
add(pages.feedsPage(model, shell, feeds));

for (const page of built) write(page.path, page.html);

// ------------------------------------------------------------------------- sitemaps and small files

const pageEntries = built.filter((page) => page.indexable).map((page) => ({ path: page.path, lastmod: page.lastmod }));
for (const [path, content] of sitemaps(model, pageEntries, jobEntries)) write(path, content);
write('/robots.txt', robotsTxt(model));
// A small public summary for other sites to show a live count (the Public Jobs card on meshrahman.com reads it).
// _headers lets any site fetch it from the browser. `site` lets the publish job recognise this site at an address.
const weekAgo = new Date(Date.parse(model.today + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
write('/summary.json', JSON.stringify({
  site: 'public-jobs',
  name: model.siteName,
  url: model.siteUrl + '/',
  openJobs: model.jobs.length,
  employersHiring: model.byEmployer.size,
  sourcesRead: model.employers.filter((employer) => employer.adapter !== 'link-only').length,
  newThisWeek: model.jobs.filter((job) => job.dateKnown && job.date >= weekAgo).length,
  closingSoon: model.jobs.filter((job) => job.closingSoon).length,
  government: model.jobs.filter((job) => model.sectors.find((sector) => sector.id === job.employer.sector)?.gov).length,
  updated: model.lastRun ? new Date(model.lastRun).toISOString() : null,
}, null, 1) + '\n');
write('/_headers', headersFile());
write('/site.webmanifest', webManifest(model));

const gzipKb = (text: string) => Math.round(gzipSync(text).length / 102.4) / 10;
console.log(
  `Built ${files.toLocaleString('en-CA')} files in ${((Date.now() - started) / 1000).toFixed(1)} s → ${outDir}\n` +
  `  ${model.jobs.length.toLocaleString('en-CA')} postings (${stubs} without full text, kept out of search engines) from ${model.byEmployer.size} employers\n` +
  `  ${built.length} browse pages (${combos} place × category), ${feeds.length} feeds, ${pageEntries.length + jobEntries.length} URLs in the sitemap\n` +
  `  search index ${Math.round(indexJson.length / 1024)} KB (${gzipKb(indexJson)} KB compressed) · site ${siteUrl} · data as of ${model.lastRun ?? 'never'}`,
);
