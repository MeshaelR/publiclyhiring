// Checks the built site before it is published. Exits with an error (and prints why) if something is off.
//   node scripts/verify-dist.ts [--dir dist]
// Reads SITE_URL like the build does: when it has a path, every internal link must start with that path.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** The free hosting plan allows 20,000 files per site; stop a little short of it. */
export const MAX_FILES = 19000;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_INDEX_GZIP = 700 * 1024;

export interface Report { files: number; pages: number; jobPages: number; sitemapUrls: number; indexGzip: number; duplicateTitles: number; problems: string[] }

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

export function verify(root: string, base = ''): Report {
  const problems: string[] = [];
  const say = (list: string[], label: string) => {
    if (list.length) problems.push(`${label} (${list.length}): ${list.slice(0, 8).join(', ')}${list.length > 8 ? ', …' : ''}`);
  };
  const files = walk(root);
  const has = (path: string) => {
    const target = join(root, path.endsWith('/') ? path + 'index.html' : path);
    return existsSync(target) && statSync(target).isFile();
  };

  if (files.length > MAX_FILES) problems.push(`${files.length} files: over the ${MAX_FILES} limit (the hosting plan stops at 20,000)`);
  say(files.filter((file) => statSync(file).size > MAX_FILE_BYTES).map((file) => file.slice(root.length)), 'files over 25 MB');
  say(['/index.html', '/404.html', '/jobs/index.html', '/robots.txt', '/sitemap.xml', '/_headers', '/favicon.svg', '/og.png'].filter((path) => !has(path)), 'missing files');

  // Search index
  let indexGzip = 0;
  const dataDir = join(root, 'data');
  const indexFiles = existsSync(dataDir) ? readdirSync(dataDir).filter((name) => /^index\.[0-9a-f]+\.json$/.test(name)) : [];
  if (indexFiles.length !== 1) problems.push(`expected one search index in /data/, found ${indexFiles.length}`);
  else {
    const text = readFileSync(join(dataDir, indexFiles[0]));
    indexGzip = gzipSync(text).length;
    if (indexGzip > MAX_INDEX_GZIP) problems.push(`search index is ${Math.round(indexGzip / 1024)} KB compressed (limit ${MAX_INDEX_GZIP / 1024} KB)`);
    try {
      const index = JSON.parse(text.toString('utf8'));
      const rows = index.t.length;
      for (const column of ['k', 'e', 'p', 'c', 'f', 'd', 'a', 'x', 'lo', 'hi']) if (index[column]?.length !== rows) problems.push(`search index column "${column}" has the wrong length`);
    } catch {
      problems.push('search index is not valid JSON');
    }
  }

  // Pages: links, titles, markup
  const htmlFiles = files.filter((file) => file.endsWith('.html'));
  const broken = new Set<string>();
  const inlineStyle: string[] = [];
  const badLd: string[] = [];
  const noindex = new Set<string>();
  const titles = new Map<string, number>();
  let jobPages = 0;
  const known = new Map<string, boolean>();
  const exists = (path: string) => {
    let hit = known.get(path);
    if (hit === undefined) known.set(path, (hit = has(path) || has(path + '/')));
    return hit;
  };
  for (const file of htmlFiles) {
    const html = readFileSync(file, 'utf8');
    const sitePath = file.slice(root.length).replace(/index\.html$/, '');
    for (const m of html.matchAll(/\s(?:href|src|action|data-index)="(\/[^"#?]*)[^"]*"/g)) {
      if (m[1].startsWith('//')) continue;
      const inSite = !base || m[1] === base || m[1].startsWith(base + '/');
      if (!inSite || !exists(decodeURI(m[1].slice(base.length) || '/'))) broken.add(`${m[1]} (on ${sitePath})`);
    }
    if (/<[a-z][^>]*\sstyle="/i.test(html) || /<script(?![^>]*\b(?:src=|type="application\/ld\+json"))[^>]*>/i.test(html)) inlineStyle.push(sitePath);
    const isNoindex = /<meta name="robots" content="noindex/.test(html);
    if (isNoindex) noindex.add(sitePath);
    else {
      if (!/<link rel="canonical" href="https?:\/\/[^"]+">/.test(html)) problems.push(`no canonical link on ${sitePath}`);
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
      if (!title) problems.push(`no title on ${sitePath}`);
      titles.set(title, (titles.get(title) ?? 0) + 1);
    }
    if (!/<meta name="description" content="[^"]{20,}"/.test(html) && sitePath !== '/404.html') problems.push(`no description on ${sitePath}`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try {
        const data = JSON.parse(m[1]);
        if (data['@type'] !== 'JobPosting') continue;
        jobPages++;
        const ok = data.title && typeof data.description === 'string' && data.description.length >= 200 && /^\d{4}-\d{2}-\d{2}$/.test(data.datePosted) &&
          data.hiringOrganization?.name && data.jobLocation?.address?.addressLocality && data.directApply === false &&
          (!data.validThrough || /^\d{4}-\d{2}-\d{2}T/.test(data.validThrough)) && (!data.baseSalary || data.baseSalary.currency === 'CAD');
        if (!ok) badLd.push(sitePath);
      } catch {
        badLd.push(sitePath);
      }
    }
  }
  say([...broken], 'broken internal links');
  say(inlineStyle, 'pages with inline styles or scripts (the content-security policy would block them)');
  say(badLd, 'pages with incomplete job markup');

  // Sitemaps: every address must be a real, indexable page
  let sitemapUrls = 0;
  const sitemapDir = join(root, 'sitemaps');
  const missing: string[] = [];
  const hidden: string[] = [];
  for (const name of existsSync(sitemapDir) ? readdirSync(sitemapDir) : []) {
    for (const m of readFileSync(join(sitemapDir, name), 'utf8').matchAll(/<loc>https?:\/\/[^/]+([^<]*)<\/loc>/g)) {
      sitemapUrls++;
      const path = base && m[1].startsWith(base + '/') ? m[1].slice(base.length) : m[1];
      if (!has(path)) missing.push(m[1]);
      else if (noindex.has(path)) hidden.push(m[1]);
    }
  }
  if (!sitemapUrls) problems.push('the sitemap lists no pages');
  say(missing, 'sitemap addresses with no page');
  say(hidden, 'sitemap addresses marked noindex');

  // Feeds must at least be well-formed enough to have a channel and matching item tags
  const feedDir = join(root, 'feeds');
  const badFeeds = (existsSync(feedDir) ? walk(feedDir) : []).filter((file) => file.endsWith('.xml')).filter((file) => {
    const text = readFileSync(file, 'utf8');
    return !text.includes('<channel>') || (text.match(/<item>/g) ?? []).length !== (text.match(/<\/item>/g) ?? []).length;
  });
  say(badFeeds.map((file) => file.slice(root.length)), 'malformed feeds');

  const duplicateTitles = [...titles.values()].reduce((sum, count) => sum + (count > 1 ? count - 1 : 0), 0);
  return { files: files.length, pages: htmlFiles.length, jobPages, sitemapUrls, indexGzip, duplicateTitles, problems };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--dir');
  const root = resolve(at >= 0 ? process.argv[at + 1] : 'dist');
  if (!existsSync(root)) {
    console.error(`No ${root} folder. Run "npm run build" first.`);
    process.exit(1);
  }
  const base = new URL((process.env.SITE_URL || 'https://publicjobs.meshrahman.com').replace(/\/+$/, '')).pathname.replace(/\/+$/, '');
  const report = verify(root, base);
  console.log(`Checked ${report.files.toLocaleString('en-CA')} files (limit ${MAX_FILES.toLocaleString('en-CA')}): ${report.pages} pages, ${report.jobPages} with job markup, ${report.sitemapUrls} sitemap addresses, search index ${Math.round(report.indexGzip / 1024)} KB compressed, ${report.duplicateTitles} repeated page titles.`);
  if (report.problems.length) {
    console.error('\nProblems:\n' + report.problems.map((problem) => '  - ' + problem).join('\n'));
    process.exit(1);
  }
  console.log('All checks passed.');
}
