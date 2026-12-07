// ApplicantPro (isolved Talent Acquisition) career sites: <tenant>.applicantpro.com/jobs/. The page's job-list
// component is given a site id and a set of options, and loads /core/jobs/<siteId>?getParams=<options> as JSON;
// each posting page embeds the full text as JSON-LD.
//
// params: { host: "enwin.applicantpro.com" }

import { parseDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, loadHtml, parseJson, structureChanged } from './util.ts';

/** The site id and options the careers page hands to its job-list component. */
export function parsePage(html: string): { domainId: string; getParams: string } {
  const domainId = /['"]JobListings['"][\s\S]{0,200}?domainId\s*:\s*(\d+)/.exec(html)?.[1];
  const getParams = /getParams\s*:\s*(\{[^{}]*\})\s*,\s*domainName/.exec(html)?.[1];
  if (!domainId || !getParams) structureChanged('applicantpro: careers page has no JobListings component data');
  parseJson(getParams, 'applicantpro getParams');
  return { domainId, getParams };
}

export function parseList(data: any): { jobs: RawJob[]; total: number } {
  const list = data?.data?.jobs;
  if (data?.success !== true || !Array.isArray(list)) structureChanged('applicantpro: list response is not {success: true, data: {jobs}}');
  const jobs: RawJob[] = [];
  for (const job of list) {
    const title = clean(job?.title);
    if (!job?.id || !job.jobUrl || !title) continue;
    const pay = clean(job.payDetails) || [job.minSalary, job.maxSalary].map(clean).filter(Boolean).map((n) => `$${n}`).join(' - ');
    jobs.push({
      sourceId: String(job.id),
      url: String(job.jobUrl),
      title,
      locationRaw: [job.city, job.abbreviation].map(clean).filter(Boolean).join(', ') || clean(job.jobLocation) || undefined,
      typeRaw: [job.employmentType, job.workplaceType].map(clean).filter((value) => value && value !== 'Other').join(', ') || undefined,
      salaryRaw: pay ? [pay, clean(job.payType)].filter(Boolean).join(' ') : undefined,
      department: clean(job.orgTitle) || undefined,
      categoryRaw: clean(job.jobCategory) || clean(job.classification) || undefined,
      postedAt: parseDate(job.startDateRef) ?? undefined, // "Nov 30, 2026"
      closesAt: job.untilFilled ? undefined : parseDate(job.endDateRef) ?? undefined,
      partial: true,
    });
  }
  if (list.length > 0 && jobs.length === 0) structureChanged('applicantpro: jobs have no id / jobUrl / title');
  return { jobs, total: Number(data.data.jobCount ?? list.length) };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  let description = '';
  $('script[type="application/ld+json"]').each((_, node) => {
    try {
      const data = JSON.parse($(node).text());
      if (data?.['@type'] === 'JobPosting' && typeof data.description === 'string') description ||= data.description;
    } catch { /* not the block we want */ }
  });
  if (!clean(description)) structureChanged('applicantpro: posting page has no JobPosting description');
  return { ...job, partial: false, descriptionHtml: description };
}

export const adapter: Adapter = {
  name: 'applicantpro',
  async list(ctx) {
    const origin = `https://${ctx.params.host}`;
    const page = await ctx.http.get(`${origin}/jobs/`);
    const { domainId, getParams } = parsePage(page.text);
    const res = await ctx.http.get(`${origin}/core/jobs/${domainId}?getParams=${encodeURIComponent(getParams)}`, { headers: { accept: 'application/json' } });
    const { jobs, total } = parseList(parseJson(res.text, 'applicantpro list'));
    return { jobs, reportedTotal: total, evidence: `api jobCount=${total}` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
