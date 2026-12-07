// Talcura career sites (ASP.NET WebForms). The public job list is /Cands/Jobs.aspx: ten postings per page,
// with no page-size control, feed or sitemap, so further pages are read the way the page's own "Next" button
// does it — by posting the page's form back. The session id travels in the URL, so no cookies are involved.
// A list of N postings costs ceil(N / 10) requests. Each posting page is one GET.
//
// params: { host: "sunnybrook.talcura.com" }

import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, queryParam, structureChanged } from './util.ts';

const MAX_PAGES = 150;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "Posted on December 07, 2026" → 2026-12-07 */
function longDate(text: string): string | undefined {
  const m = /([A-Za-z]+)\s+(\d{1,2}),\s*(20\d{2})/.exec(text);
  const month = m ? MONTHS.indexOf(m[1].toLowerCase()) + 1 : 0;
  return m && month ? `${m[3]}-${pad(month)}-${pad(Number(m[2]))}` : undefined;
}

/** "12/4/2026" (month first) → 2026-12-04 */
function shortDate(text: string): string | undefined {
  const m = /^(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(text.trim());
  return m && Number(m[1]) <= 12 && Number(m[2]) <= 31 ? `${m[3]}-${pad(Number(m[1]))}-${pad(Number(m[2]))}` : undefined;
}

/** Some employers put their reference number on the end of the title: "… - Regular Full-Time 2026-19475". */
export function splitReference(title: string): { title: string; reference?: string } {
  const m = /^(.*\S)\s*(?:[-–]\s*)?\b(20\d{2}-\d{3,6}[A-Z]?)$/.exec(title);
  return m ? { title: m[1].replace(/\s*[-–]\s*$/, ''), reference: m[2] } : { title };
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function recognise(html: string, what: string) {
  const $ = loadHtml(html);
  if (!$('form#aspnetForm').length) structureChanged(`talcura ${what}: not a Talcura page (${clean($('title').text()).slice(0, 60) || 'no title'})`);
  return $;
}

/** Postings on one page of the job list. */
export function parseList(html: string, base: string): RawJob[] {
  const $ = recognise(html, 'list');
  const results = $('.results');
  if (!results.length || !$('[id$="lSearchResults"]').length) structureChanged('talcura list: no search results section');
  // The line under the title is the location on some sites and the position type on others; the search
  // form's own "type" filter lists the position types, which tells them apart.
  const typeNames = new Set($('[id$="cbJobType_DropDown"] li').map((_, li) => clean($(li).text()).toLowerCase()).get());
  const jobs: RawJob[] = [];
  results.find('li a[href*="JobId="]').each((_, node) => {
    const link = $(node);
    const sourceId = queryParam(absoluteUrl(link.attr('href'), base + '/Cands/'), 'JobId');
    const heading = link.find('.title').first().clone();
    heading.find('.featured').remove();
    const { title, reference } = splitReference(clean(heading.text()));
    if (!sourceId || !title) return;
    const labelled = clean(link.find('.links .type').first().text());
    const line = clean(link.find('.desc > div').not('.date').first().text());
    const lineIsType = !labelled && typeNames.has(line.toLowerCase());
    jobs.push({
      sourceId,
      url: `${base}/Cands/Job.aspx?JobId=${sourceId}`,
      title,
      locationRaw: (lineIsType ? '' : line) || undefined,
      typeRaw: labelled || (lineIsType ? line : '') || undefined,
      postedAt: longDate(clean(link.find('.date').first().text())),
      reqId: reference,
      partial: true,
    });
  });
  if (!jobs.length && !emptyMessage(html)) structureChanged('talcura list: no postings and no "no results" message');
  return jobs;
}

/** The site's own wording when a list has no postings ("There are no openings at this time…"), or ''. */
export function emptyMessage(html: string): string {
  const $ = loadHtml(html);
  const results = $('.results');
  if (results.find('li a[href*="JobId="]').length) return '';
  return clean(results.find('p.empty').first().text()).slice(0, 120);
}

/** "Jobs 11 to 20 of 474" under the list. Absent when everything fits on one page. */
export function parsePager(html: string): { from: number; to: number; total: number } | null {
  const m = /Jobs\s+(\d+)\s+to\s+(\d+)\s+of\s+(\d+)/i.exec(clean(loadHtml(html)('[id$="lPagging"]').first().text()));
  return m ? { from: Number(m[1]), to: Number(m[2]), total: Number(m[3]) } : null;
}

/** The form post the pager's "Next" button makes, or null when the page has no such button. */
export function nextPageForm(html: string, pageUrl: string): { action: string; fields: Record<string, string> } | null {
  const $ = loadHtml(html);
  const form = $('form#aspnetForm');
  const target = $('button.rdpPageNext').first().attr('name');
  const action = absoluteUrl(form.attr('action'), pageUrl);
  if (!form.length || !target || !action) return null;
  const fields: Record<string, string> = {};
  form.find('input[type="hidden"]').each((_, input) => {
    const name = $(input).attr('name');
    if (name) fields[name] = $(input).attr('value') ?? '';
  });
  if (!fields.__VIEWSTATE) return null;
  fields.__EVENTTARGET = target;
  fields.__EVENTARGUMENT = '';
  return { action, fields };
}

// Facts that travel in their own fields rather than in the description.
const CARRIED = /^(date posted|location|reference no\.?|position type|salary range)$/i;

/** One posting page: the labelled facts above the text, and the text itself. */
export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = recognise(html, 'posting');
  const heading = clean($('[id$="titleLabel"]').first().text() || $('.job-title').first().text());
  const body = $('.c-j-desc').first();
  if (!heading || !body.length) structureChanged('talcura posting: no title or description (posting may have been removed)');

  const facts = new Map<string, string>();
  $('.job-info p').each((_, row) => {
    const label = clean($(row).find('.job-info-l').first().text());
    const value = clean($(row).find('span').not('.job-info-l').first().text());
    if (label && value) facts.set(label, value);
  });
  const fact = (pattern: RegExp) => [...facts].find(([label]) => pattern.test(label))?.[1];

  const rows = [...facts]
    .filter(([label]) => !CARRIED.test(label))
    // "Contract End Date" would read as the posting's closing date further down the line; say it differently.
    .map(([label, value]) => `<li>${escapeHtml(/^contract end date$/i.test(label) ? 'Contract ends' : label)}: ${escapeHtml(value)}</li>`);

  const reference = fact(/^reference no/i);
  let title = splitReference(heading).title;
  if (reference && heading.endsWith(reference)) title = heading.slice(0, -reference.length).replace(/\s*[-–]?\s*$/, '');
  return {
    ...job,
    partial: false,
    title: title || job.title,
    descriptionHtml: (rows.length ? `<ul>${rows.join('')}</ul>\n` : '') + (body.html() ?? '').trim(),
    locationRaw: fact(/^location$/i) ?? job.locationRaw,
    typeRaw: fact(/^position type$/i) ?? job.typeRaw,
    salaryRaw: fact(/^salary range$/i),
    department: fact(/^department$/i),
    reqId: reference ?? job.reqId,
    postedAt: shortDate(fact(/^date posted$/i) ?? '') ?? job.postedAt,
  };
}

export const adapter: Adapter = {
  name: 'talcura',
  async list(ctx) {
    const base = `https://${String(ctx.params.host).replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`;
    let res = await ctx.http.get(`${base}/Cands/Jobs.aspx`);
    const jobs = new Map<string, RawJob>();
    let total: number | undefined;
    let pages = 0;
    for (;;) {
      pages++;
      const page = parseList(res.text, base);
      for (const job of page) if (!jobs.has(job.sourceId)) jobs.set(job.sourceId, job);
      const pager = parsePager(res.text);
      if (!pager) break; // everything is on this page
      total = pager.total;
      if (pager.to >= pager.total) break;
      const next = nextPageForm(res.text, res.url);
      if (!next || !page.length) structureChanged(`talcura list: pager shows ${pager.to} of ${pager.total} but there is no next page to ask for`);
      if (pages >= MAX_PAGES) structureChanged(`talcura list: more than ${MAX_PAGES} pages`);
      res = await ctx.http.postForm(next.action, next.fields);
      const after = parsePager(res.text);
      if (!after || after.from !== pager.to + 1) structureChanged(`talcura list: asked for the page after ${pager.to} but got "${after ? `${after.from} to ${after.to}` : 'no pager'}"`);
    }
    const list = [...jobs.values()];
    if (!list.length) return { jobs: [], evidence: `page says "${emptyMessage(res.text)}"` };
    return {
      jobs: list,
      reportedTotal: total,
      evidence: total === undefined ? `list page shows ${list.length} posting(s), no pager` : `pager says ${total} job(s); read ${list.length} over ${pages} page(s)`,
    };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
