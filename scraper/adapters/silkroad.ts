// SilkRoad Recruiting / OpenHire career portals (jobs-ca.silkroad.com/<Company>/Careers). The job list is
// plain server-rendered HTML, 10 postings a page (?page=N, "Page 1 of 4"); each posting has its own page.
// robots.txt asks for 10 s between requests, which ctx.http honours.
//
// params: { base: "https://jobs-ca.silkroad.com/Baycrest/Careers" }

import { instantToDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, structureChanged } from './util.ts';

export function parseList(html: string, base: string): { jobs: RawJob[]; pages: number } {
  const $ = loadHtml(html);
  const jobs: RawJob[] = [];
  $('a[id^="Jobs_PagedJobList_Job-"]').each((_, node) => {
    const link = $(node);
    const sourceId = (link.attr('id') ?? '').replace('Jobs_PagedJobList_Job-', '');
    const title = clean(link.find('.sr-panel__title').first().text());
    const url = absoluteUrl(link.attr('href'), base);
    if (!sourceId || !title || !url) return;
    jobs.push({
      sourceId,
      url,
      title,
      locationRaw: clean(link.find('.sr-panel__location').first().text()) || undefined,
      categoryRaw: clean(link.closest('article').find('h2').first().text()) || undefined,
      partial: true,
    });
  });
  if (jobs.length === 0 && !$('[id^="Jobs_JobSearchResults_NoResults"]').length) {
    structureChanged('silkroad: neither job panels nor the "no results" notice were found');
  }
  const pager = /Page\s+\d+\s+of\s+(\d+)/i.exec($('#Jobs_PagedJobList_CurrentPageText').text());
  return { jobs, pages: pager ? Number(pager[1]) : 1 };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  let posting: any = null;
  $('script[type="application/ld+json"]').each((_, node) => {
    try {
      const data = JSON.parse($(node).text());
      if (data?.['@type'] === 'JobPosting') posting ??= data;
    } catch { /* not the block we want */ }
  });
  // The posting text, then any standing notes the employer appends to every posting.
  const blocks = $('.sr-job-detail__description [id^="ConfigurablePageDetail__"]').toArray().map((node) => $(node).html() ?? '');
  const description = blocks.join('\n').trim() || (typeof posting?.description === 'string' ? posting.description : '');
  if (!clean(description)) structureChanged('silkroad: posting page has no job description');
  const address = posting?.jobLocation?.address ?? {};
  return {
    ...job,
    partial: false,
    title: clean($('#Jobs_JobDetail_TitleText').first().text()) || job.title,
    descriptionHtml: description,
    locationRaw: [address.streetAddress, address.addressLocality].map(clean).filter(Boolean).join(', ') || job.locationRaw,
    typeRaw: clean(posting?.employmentType).replace(/_/g, ' ') || undefined,
    reqId: clean(posting?.identifier?.value) || undefined,
    postedAt: instantToDate(posting?.datePosted) ?? undefined,
  };
}

export const adapter: Adapter = {
  name: 'silkroad',
  async list(ctx) {
    const base = String(ctx.params.base).replace(/\/$/, '');
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let pages = 1;
    for (let page = 1; page <= pages && page <= 60; page++) {
      const res = await ctx.http.get(page === 1 ? base : `${base}?page=${page}`);
      const parsed = parseList(res.text, base);
      if (page === 1) pages = parsed.pages;
      else if (parsed.jobs.length === 0) structureChanged(`silkroad: page ${page} of ${pages} has no postings`);
      for (const job of parsed.jobs) {
        if (seen.has(job.sourceId)) continue;
        seen.add(job.sourceId);
        jobs.push(job);
      }
    }
    return { jobs, evidence: jobs.length ? `${pages} list page(s), ${jobs.length} posting(s)` : 'page says "Can\'t find results that match"' };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
