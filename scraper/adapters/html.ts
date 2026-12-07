// Config-driven adapter for employers that post jobs on an ordinary web page (no career system).
// Everything site-specific lives in the employer's params in sources/employers.json:
//
//   url        list page, or an array of list pages
//   item       CSS selector for each posting (a link, or a block that contains one)
//   link       selector inside the item for its <a> (default: the item itself, or its first link)
//   title      selector inside the item for the title (default: the link text)
//   fields     { location, closes, posted, type, department, salary }: selectors inside the item
//   inline     selector inside the item holding the full posting text, when the list page carries it
//   next       selector for the "next page" link (followed for up to `maxPages`, default 10)
//   empty      text the page shows when nothing is open ("no current opportunities")
//   anchor     selector that is always on the page; with it, a page listing nothing counts as "none open"
//   include / exclude   regular expressions tested against "title url" to keep or skip items
//   idFrom     regular expression with one capture group, applied to the posting URL (default: its path and query)
//   detail     { content, remove?, title?, fields? }: how to read a posting's own page; omit to list links only
//
// Links to PDFs are listed without a description.

import type { Adapter, AdapterContext, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, structureChanged } from './util.ts';

type Fields = Partial<Record<'location' | 'closes' | 'posted' | 'type' | 'department' | 'salary', string>>;
export interface DetailConfig { content: string; remove?: string; title?: string; fields?: Fields }
export interface HtmlParams {
  url: string | string[]; item: string; link?: string; title?: string; fields?: Fields; inline?: string; next?: string;
  empty?: string; anchor?: string; include?: string; exclude?: string; idFrom?: string; maxPages?: number; detail?: DetailConfig;
}

export function sourceIdFor(url: string, idFrom?: string): string {
  if (idFrom) {
    const m = new RegExp(idFrom).exec(url);
    if (m?.[1]) return m[1];
  }
  try {
    const u = new URL(url);
    const hash = u.hash.length > 1 ? u.hash : '';
    return (u.pathname.replace(/\/+$/, '').replace(/\.(pdf|html?|aspx?|php)$/i, '') + u.search + hash).replace(/^\//, '') || u.host;
  } catch {
    return url;
  }
}

function applyFields(target: RawJob, read: (selector: string) => string, fields: Fields | undefined): void {
  if (!fields) return;
  if (fields.location) target.locationRaw = read(fields.location) || target.locationRaw;
  if (fields.closes) target.closesAt = read(fields.closes) || target.closesAt;
  if (fields.posted) target.postedAt = read(fields.posted) || target.postedAt;
  if (fields.type) target.typeRaw = read(fields.type) || target.typeRaw;
  if (fields.department) target.department = read(fields.department) || target.department;
  if (fields.salary) target.salaryRaw = read(fields.salary) || target.salaryRaw;
}

export interface ListPage { jobs: RawJob[]; next: string | null; empty: boolean }

export function parseListPage(html: string, pageUrl: string, params: HtmlParams): ListPage {
  const $ = loadHtml(html);
  const jobs: RawJob[] = [];
  const include = params.include ? new RegExp(params.include, 'i') : null;
  const exclude = params.exclude ? new RegExp(params.exclude, 'i') : null;
  $(params.item).each((_, node) => {
    const item = $(node);
    const anchor = params.link ? item.find(params.link).first() : item.is('a[href]') ? item : item.find('a[href]').first();
    const url = absoluteUrl(anchor.attr('href'), pageUrl);
    const title = clean(params.title ? item.find(params.title).first().text() : anchor.text());
    if (!title || (!url && !params.inline)) return;
    const postingUrl = url || `${pageUrl}#${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    if (/^(mailto|tel|javascript):/i.test(postingUrl)) return;
    const probe = `${title} ${postingUrl}`;
    if ((include && !include.test(probe)) || (exclude && exclude.test(probe))) return;
    const job: RawJob = { sourceId: sourceIdFor(postingUrl, params.idFrom), url: postingUrl, title };
    applyFields(job, (selector) => clean(item.find(selector).first().text()), params.fields);
    if (params.inline) {
      job.descriptionHtml = item.find(params.inline).first().html() ?? '';
    } else if (params.detail && !/\.pdf(\?|#|$)/i.test(postingUrl)) {
      job.partial = true;
    } else {
      job.descriptionHtml = '';
    }
    jobs.push(job);
  });
  const nextHref = params.next ? $(params.next).first().attr('href') : undefined;
  const text = clean($('body').text()).toLowerCase();
  const empty = (!!params.empty && text.includes(params.empty.toLowerCase())) || (!!params.anchor && $(params.anchor).length > 0);
  return { jobs, next: nextHref ? absoluteUrl(nextHref, pageUrl) : null, empty };
}

export function parseDetailPage(html: string, job: RawJob, detail: DetailConfig): RawJob {
  const $ = loadHtml(html);
  const content = $(detail.content).first();
  if (!content.length) structureChanged(`html: "${detail.content}" not found on ${job.url}`);
  // Read the title and fields before stripping anything, in case they sit inside the content block.
  const title = detail.title ? clean($(detail.title).first().text()) : '';
  const out: RawJob = { ...job, partial: false };
  if (title) out.title = title;
  applyFields(out, (selector) => clean($(selector).first().text()), detail.fields);
  if (detail.remove) content.find(detail.remove).remove();
  out.descriptionHtml = content.html() ?? '';
  return out;
}

/** Shared by the html and feed adapters. */
export async function fetchDetail(ctx: AdapterContext, job: RawJob, detail: DetailConfig): Promise<RawJob> {
  const res = await ctx.http.get(job.url);
  return parseDetailPage(res.text, job, detail);
}

export const adapter: Adapter = {
  name: 'html',
  async list(ctx) {
    const params = ctx.params as HtmlParams;
    const jobs: RawJob[] = [];
    let sawEmpty = false;
    let pages = 0;
    for (const start of Array.isArray(params.url) ? params.url : [params.url]) {
      let url: string | null = start;
      const visited = new Set<string>();
      for (let page = 0; url && !visited.has(url) && page < (params.maxPages ?? 10); page++) {
        visited.add(url);
        const res = await ctx.http.get(url);
        const parsed = parseListPage(res.text, res.url, params);
        pages++;
        jobs.push(...parsed.jobs);
        sawEmpty ||= parsed.empty;
        url = parsed.next;
      }
    }
    if (!jobs.length && !sawEmpty) structureChanged('html: no postings matched, and the page does not show its "nothing open" text');
    return { jobs, evidence: jobs.length ? `${jobs.length} item(s) on ${pages} page(s)` : 'page shows no open postings' };
  },
  async detail(ctx, job) {
    const detail = (ctx.params as HtmlParams).detail;
    return detail ? fetchDetail(ctx, job, detail) : { ...job, partial: false };
  },
};
