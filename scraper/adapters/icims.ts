// iCIMS career portals (https://<something>.icims.com): the portal's own search-results and posting pages,
// read in their plain form (in_iframe=1, the page the employer's wrapper shows inside a frame).
//
// params: { host: "careers-peelregion.icims.com" }
//
// The list is 20 cards a page ("Search Results Page 1 of 14") with a teaser; the full text is on the posting page.
// robots.txt on these hosts disallows /jobs/*login, /jobs/*candidate and /jobs/*referral, which also catches a
// posting whose title happens to contain one of those words; such a posting keeps the list teaser only.

import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, structureChanged } from './util.ts';

type Doc = ReturnType<typeof loadHtml>;
type Field = [label: string, value: string];

const MAX_PAGES = 200;
const NO_JOBS = /no jobs were found|no (?:current )?(?:job )?openings|aucun (?:emploi|poste)/i;

/** "12/11/2026 11:59 AM" (month first) → "2026-12-11". */
function portalDate(value: string): string | undefined {
  const m = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(value);
  if (!m) return undefined;
  let [month, day] = [Number(m[1]), Number(m[2])];
  if (month > 12) [month, day] = [day, month];
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "CA-ON-Mississauga | CA-ON-Oakville | CA-ON-Mississauga" → "Mississauga, ON; Oakville, ON". */
function portalLocation(value: string): string | undefined {
  const places: string[] = [];
  for (const part of value.split('|')) {
    const text = clean(part);
    const coded = /^[A-Z]{2}-([A-Z]{2})-(.+)$/.exec(text);
    const place = coded ? `${coded[2]}, ${coded[1]}` : text;
    if (place && !places.includes(place)) places.push(place);
  }
  return places.join('; ') || undefined;
}

/** Label/value pairs of a card or posting header: the definition list plus the "header left/right" corners. */
function headerFields($: Doc, scope: ReturnType<Doc>): Field[] {
  const fields: Field[] = [];
  scope.find('.iCIMS_JobHeaderTag').each((_, node) => {
    const tag = $(node);
    const label = clean(tag.find('.iCIMS_JobHeaderField').first().text()).replace(/\s*:$/, '');
    const value = clean(tag.find('.iCIMS_JobHeaderData').first().text());
    if (label && value) fields.push([label, value]);
  });
  scope.find('.header').each((_, node) => {
    const corner = $(node);
    const label = clean(corner.find('.field-label').first().text());
    const holder = corner.children('span').not('.field-label').first();
    const value = clean(holder.attr('title')) || clean(holder.text());
    if (label && value) fields.push([label, value]);
  });
  return fields;
}

const moneyIn = (value: string) => /\$\s?\d[\d,]*(?:\.\d+)?/.exec(value)?.[0];

/** Fills the short fields of a posting from whatever labels this employer's portal shows. */
function applyFields(job: RawJob, fields: Field[]): RawJob {
  const out = { ...job };
  const types: string[] = [];
  const pay: Field[] = [];
  let min: string | undefined;
  let max: string | undefined;
  let program: string | undefined;
  for (const [label, value] of fields) {
    const yes = /^(yes|oui)$/i.test(value);
    const no = /^(no|non)$/i.test(value);
    if (/^posted date$/i.test(label)) out.postedAt = portalDate(value) ?? out.postedAt;
    else if (/\b(clos\w+|end|deadline)\b.*\bdate\b|\bdate\b.*\b(clos\w+|deadline)\b/i.test(label)) out.closesAt = portalDate(value) ?? out.closesAt;
    else if (/\blocations?\b/i.test(label)) out.locationRaw = portalLocation(value) ?? out.locationRaw;
    else if (/^(min|minimum)\b/i.test(label) && /\d/.test(value)) min = value;
    else if (/^(max|maximum)\b/i.test(label) && /\d/.test(value)) max = value;
    else if (/\b(salary|pay|wage|compensation|hourly rate|rate of pay)\b/i.test(label) && /\d/.test(value)) pay.push([label, value]);
    else if (/\b(hybrid|remote)\b/i.test(label) && (yes || no)) { if (yes) types.push(/hybrid/i.test(label) ? 'Hybrid' : 'Remote'); }
    else if (yes || no) continue;
    else if (/\b(type|status)\b/i.test(label) && !/\bpost/i.test(label)) types.unshift(value);
    else if (/^department\b/i.test(label)) out.department = value;
    else if (/^(program|division|portfolio)\b/i.test(label)) program = value;
    else if (/^(job )?(category|categories|family|function)$/i.test(label) && value.length <= 80) out.categoryRaw = value;
    else if (!out.reqId && /^\d{4}-\d+$/.test(value)) out.reqId = value;
  }
  if (program) { if (!out.department) out.department = program; else if (!out.categoryRaw) out.categoryRaw = program; }
  if (types.length) out.typeRaw = [...new Set(types)].join(' | ');
  const low = min && moneyIn(min);
  const high = max && moneyIn(max);
  if (low && high) out.salaryRaw = `${low} - ${high}${max!.slice(max!.indexOf(high) + high.length)}`;
  else if (min || max) out.salaryRaw = [min && `Min: ${min}`, max && `Max: ${max}`].filter(Boolean).join('; ');
  else if (pay.length) out.salaryRaw = pay.map(([label, value]) => `${label}: ${value}`).join('; ');
  return out;
}

export interface IcimsPage { jobs: RawJob[]; page: number; pages: number; empty: boolean }

/** One page of search results. Throws unless it shows posting cards or the portal's own "no jobs" message. */
export function parseList(html: string, base: string): IcimsPage {
  const $ = loadHtml(html);
  const cards = $('.iCIMS_JobCardItem');
  if (!cards.length) {
    const message = clean($('.iCIMS_Message').not('.iCIMS_NoDisplay').text());
    if (NO_JOBS.test(message)) return { jobs: [], page: 1, pages: 1, empty: true };
    structureChanged('icims: no posting cards and no "no jobs were found" message');
  }
  const paging = /Page\s+(\d+)\s+of\s+(\d+)/i.exec(clean($('.iCIMS_SubHeader_Jobs').text()));
  if (!paging) structureChanged('icims: results header does not say "Page x of y"');
  const jobs: RawJob[] = [];
  cards.each((_, node) => {
    const card = $(node);
    const anchor = card.find('a[href*="/jobs/"]').first();
    const href = absoluteUrl(anchor.attr('href'), base);
    const id = /\/jobs\/(\d+)\//.exec(href)?.[1];
    const title = clean(anchor.find('h3').first().text()) || clean(anchor.attr('title')).replace(/^\d+\s*-\s*/, '');
    if (!id || !title) return;
    const url = new URL(href);
    url.search = '';
    const teaser = clean(card.find('.description').first().text());
    jobs.push(applyFields({
      sourceId: id,
      url: url.toString(),
      title,
      descriptionHtml: teaser ? `<p>${teaser.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>` : undefined,
      partial: true,
    }, headerFields($, card)));
  });
  if (!jobs.length) structureChanged('icims: posting cards without a /jobs/<id>/ link');
  return { jobs, page: Number(paging[1]), pages: Number(paging[2]), empty: false };
}

/** The first JobPosting object in the page's JSON-LD, if any. Only its location is trusted. */
function structuredData($: Doc): any {
  let found: any;
  $('script[type="application/ld+json"]').each((_, node) => {
    if (found) return;
    try {
      const data = JSON.parse($(node).text());
      for (const entry of Array.isArray(data) ? data : [data]) if (entry?.['@type'] === 'JobPosting') found = entry;
    } catch { /* not JSON: ignore */ }
  });
  return found;
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const content = $('.iCIMS_JobContent').first();
  if (!content.length) structureChanged('icims: posting page has no .iCIMS_JobContent');
  const sections: string[] = [];
  const blocks = content.find('.iCIMS_InfoMsg_Job');
  blocks.each((_, node) => {
    const block = $(node);
    const body = (block.find('.iCIMS_Expandable_Text').first().html() ?? block.html() ?? '').trim();
    if (!clean(loadHtml(body).text())) return;
    const heading = clean(block.prevAll('.iCIMS_InfoField_Job').first().text());
    // A lone "Job Description" heading says nothing; several sections keep theirs.
    sections.push(heading && blocks.length > 1 ? `<h2>${heading}</h2>\n${body}` : body);
  });
  if (!sections.length) structureChanged('icims: posting page has no description sections');

  const data = structuredData($);
  const places: string[] = [];
  for (const place of Array.isArray(data?.jobLocation) ? data.jobLocation : data?.jobLocation ? [data.jobLocation] : []) {
    const text = [place?.address?.addressLocality, place?.address?.addressRegion].map((part) => clean(part)).filter((part) => part && part !== 'UNAVAILABLE').join(', ');
    if (text && !places.includes(text)) places.push(text);
  }
  const base: RawJob = {
    ...job,
    partial: false,
    title: clean(content.find('h1.iCIMS_Header').first().text()) || job.title,
    descriptionHtml: sections.join('\n'),
    // The structured data's datePosted / validThrough are not used: when the portal hides those dates they
    // are filled with placeholders (two years ago, a year from now).
    locationRaw: job.locationRaw ?? (places.join('; ') || undefined),
  };
  return applyFields(base, headerFields($, content.find('.iCIMS_JobsTable').first()));
}

export const listUrl = (host: string, page: number) => `https://${host}/jobs/search?ss=1&pr=${page}&in_iframe=1`;
export const detailUrl = (job: RawJob) => `${job.url}?in_iframe=1`;

export const adapter: Adapter = {
  name: 'icims',
  async list(ctx) {
    const host = String(ctx.params.host ?? '');
    if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error('icims: params need host');
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let pages = 1;
    for (let page = 0; page < pages; page++) {
      const res = await ctx.http.get(listUrl(host, page));
      const parsed = parseList(res.text, `https://${host}`);
      if (parsed.empty) {
        if (page === 0) return { jobs: [], evidence: 'page says "no jobs were found"' };
        break; // postings closed while paging
      }
      if (parsed.page !== page + 1) structureChanged(`icims: asked for page ${page + 1}, got page ${parsed.page}`);
      pages = parsed.pages;
      if (pages > MAX_PAGES) structureChanged(`icims: ${pages} pages of results`);
      for (const job of parsed.jobs) {
        if (seen.has(job.sourceId)) continue;
        seen.add(job.sourceId);
        jobs.push(job);
      }
    }
    return { jobs, evidence: `${pages} page(s) of results, ${jobs.length} posting(s)` };
  },
  async detail(ctx, job) {
    const url = detailUrl(job);
    if (!(await ctx.http.allowed(url))) {
      ctx.log(`robots.txt disallows the page for posting ${job.sourceId}; keeping the list teaser`);
      return { ...job, partial: false };
    }
    const res = await ctx.http.get(url);
    return parseDetail(res.text, job);
  },
};
