// JazzHR career pages: https://<tenant>.applytojob.com/apply lists every open posting on one page
// (links /apply/<id>/<slug>); the posting page has the text plus a schema.org JobPosting block.
//
// params: { tenant: "countyofessex" }

import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, structureChanged } from './util.ts';

const baseUrl = (tenant: string) => `https://${tenant}.applytojob.com`;

/** Posting id: the path segment after /apply/. */
function postingId(url: string): string {
  return /\/apply\/([A-Za-z0-9]+)(?:\/|$|\?)/.exec(url)?.[1] ?? '';
}

export interface JazzList { jobs: RawJob[]; /** The page's own "no open positions" notice, when shown. */ emptyNotice?: string }

export function parseList(html: string, base: string): JazzList {
  const $ = loadHtml(html);
  const list = $('.jobs-list').first();
  if (!list.length) structureChanged('jazzhr: career page has no jobs list');
  const jobs: RawJob[] = [];
  list.find('li.list-group-item').each((_, node) => {
    const item = $(node);
    const link = item.find('.list-group-item-heading a[href], a[href*="/apply/"]').first();
    const url = absoluteUrl(link.attr('href'), base);
    const sourceId = postingId(url);
    const title = clean(link.text());
    if (!sourceId || !title) return;
    const attribute = (icon: string) => clean(item.find(`.list-group-item-text li:has(i.${icon})`).first().text()) || undefined;
    jobs.push({
      sourceId,
      url,
      title,
      locationRaw: attribute('fa-map-marker'),
      department: attribute('fa-sitemap'),
      partial: true,
    });
  });
  const heading = clean(list.find('.page-title').first().text());
  const emptyNotice = /no (?:open|current) (?:positions|openings|opportunities)/i.test(heading) ? heading : undefined;
  if (!jobs.length && !emptyNotice) structureChanged('jazzhr: jobs list has no postings and no "no open positions" notice');
  return { jobs, emptyNotice };
}

/** The JobPosting block among the page's JSON-LD scripts. */
function jobPosting(html: string): any {
  const $ = loadHtml(html);
  for (const node of $('script[type="application/ld+json"]').toArray()) {
    try {
      const data = JSON.parse($(node).text());
      if (data?.['@type'] === 'JobPosting') return data;
    } catch { /* not ours */ }
  }
  return null;
}

function salaryText(base: any): string | undefined {
  const value = base?.value;
  const min = Number(value?.minValue);
  const max = Number(value?.maxValue ?? value?.minValue);
  if (!Number.isFinite(min) || min <= 0) return undefined;
  const unit = ({ YEAR: 'per year', HOUR: 'per hour', MONTH: 'per month', WEEK: 'per week' } as Record<string, string>)[String(value?.unitText ?? '').toUpperCase()] ?? '';
  const money = (n: number) => `$${n.toLocaleString('en-CA', { maximumFractionDigits: 2 })}`;
  return `${max > min ? `${money(min)} - ${money(max)}` : money(min)} ${unit}`.trim();
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const description = $('#job-description').first();
  if (!description.length) structureChanged('jazzhr: posting page has no job description block');
  const header = $('.job-header').first();
  const attribute = (title: string) => clean(header.find(`[title="${title}"]`).first().text()) || undefined;
  const posting = jobPosting(html);
  const posted = String(posting?.datePosted ?? '');
  return {
    ...job,
    partial: false,
    title: clean(header.find('h1, h2').first().text()) || job.title,
    descriptionHtml: description.html() ?? '',
    locationRaw: attribute('Location') ?? job.locationRaw,
    department: attribute('Department') ?? job.department,
    typeRaw: attribute('Type'),
    salaryRaw: salaryText(posting?.baseSalary),
    postedAt: /^\d{4}-\d{2}-\d{2}/.test(posted) ? posted.slice(0, 10) : undefined,
    // validThrough is always datePosted + 90 days, not a closing date: left for the normaliser to find in the text.
  };
}

export const adapter: Adapter = {
  name: 'jazzhr',
  async list(ctx) {
    const base = baseUrl(String(ctx.params.tenant));
    const res = await ctx.http.get(`${base}/apply`);
    const { jobs, emptyNotice } = parseList(res.text, base);
    return { jobs, evidence: emptyNotice ? `page says "${emptyNotice}"` : `career page lists ${jobs.length} posting(s)` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
