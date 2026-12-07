// TalentPoolBuilder (TalentPool ATS) career pages: <tenant>.talentpoolbuilder.com. The page carries a small JSON
// config block and then asks /jbApi/v1/jobs/list for every open posting; each posting has its own page with the text.
//
// params: { host: "cityofwaterloo.talentpoolbuilder.com" }

import { parseDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, loadHtml, parseJson, structureChanged } from './util.ts';

const LANG = 'en-ca';

/** The values the career page passes to its own list request. */
export function parseConfig(html: string): Record<string, string> {
  const raw = loadHtml(html)('script#json-data').first().text();
  const data = raw.trim() ? parseJson(raw, 'talentpoolbuilder config') : null;
  if (!data || data.cpId === undefined) structureChanged('talentpoolbuilder: career page has no json-data block with cpId');
  return {
    cp_id: String(data.cpId),
    brands: String(data.brands ?? ''),
    type: String(data.type ?? 'Public'),
    timezone: String(data.timezone ?? ''),
    siteId: String(data.jobDistributionSiteId ?? ''),
  };
}

/** Same address the career page builds for a posting (it encodes the title twice). */
function postingUrl(origin: string, job: any, siteId: string): string {
  const titleUrl = String(job.job_title_url ?? job.job_title ?? '');
  let slug = encodeURIComponent(titleUrl);
  if (slug.length > 255) {
    const keep = titleUrl.length - (slug.length - 255);
    slug = encodeURIComponent(titleUrl.slice(0, keep > 0 ? keep : 50));
  }
  return encodeURI(`${origin}/${slug}/${job.campaign_id}/${siteId}?l=${LANG}`);
}

export function parseList(data: any, origin: string, siteId = ''): RawJob[] {
  if (!data || data.result !== true) structureChanged('talentpoolbuilder: list response is not {result: true, jobs}');
  // With nothing open the API sends something other than an array; the page itself treats that as "No jobs".
  if (!Array.isArray(data.jobs)) return [];
  const jobs: RawJob[] = [];
  for (const job of data.jobs) {
    const title = clean(job.job_title);
    if (!job.campaign_id || !title) continue;
    jobs.push({
      sourceId: String(job.campaign_id),
      url: postingUrl(origin, job, siteId),
      title,
      locationRaw: clean(job.location) || clean(job.address_display) || undefined,
      typeRaw: [job.employment_status_name, job.work_environment].map(clean).filter(Boolean).join(', ') || undefined,
      salaryRaw: clean(job.wage) || undefined,
      department: clean(job.department_name) || undefined,
      reqId: clean(job.job_code) || undefined,
      postedAt: parseDate(job.campaign_start) ?? undefined, // "Dec 4, 2026"
      closesAt: parseDate(job.campaign_end) ?? undefined,
      partial: true,
    });
  }
  if (data.jobs.length > 0 && jobs.length === 0) structureChanged('talentpoolbuilder: jobs have no campaign_id / job_title');
  return jobs;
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
  description ||= $('.cp-job-description').first().html() ?? '';
  if (!clean(description)) structureChanged('talentpoolbuilder: posting page has no job description');
  return { ...job, partial: false, descriptionHtml: description };
}

export const adapter: Adapter = {
  name: 'talentpoolbuilder',
  async list(ctx) {
    const origin = `https://${ctx.params.host}`;
    const page = await ctx.http.get(`${origin}/?l=${LANG}`);
    const { siteId, ...fields } = parseConfig(page.text);
    const res = await ctx.http.postForm(`${origin}/jbApi/v1/jobs/list`, { ...fields, remote: '1', language: LANG }, { headers: { accept: 'application/json' } });
    const data = parseJson(res.text, 'talentpoolbuilder list');
    const jobs = parseList(data, origin, siteId);
    return { jobs, evidence: Array.isArray(data.jobs) ? `api returned ${data.jobs.length} job(s)` : `api result=true, jobs=${JSON.stringify(data.jobs ?? null)}` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
