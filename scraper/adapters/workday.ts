// Workday career sites: the same public JSON the site's own pages use.
//
// params: { host: "milton.wd10.myworkdayjobs.com", tenant: "milton", site: "TownOfMilton" }
//         (or host "wd10.myworkdaysite.com" for tenants on the shared host)

import { torontoToday } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, daysAgo, parseJson, structureChanged } from './util.ts';

const PAGE = 20;

function postedFromText(text: string | undefined, today: string): string | undefined {
  const value = clean(text).toLowerCase();
  if (!value || /\+/.test(value)) return undefined; // "Posted 30+ Days Ago"
  if (value.includes('today')) return today;
  if (value.includes('yesterday')) return daysAgo(today, 1);
  const days = /(\d+)\s+days?\s+ago/.exec(value);
  return days ? daysAgo(today, Number(days[1])) : undefined;
}

export function parseList(data: any, base: string, today: string): RawJob[] {
  if (!data || !Array.isArray(data.jobPostings)) structureChanged('workday: no jobPostings array');
  const jobs: RawJob[] = [];
  for (const posting of data.jobPostings) {
    const path: string = posting.externalPath ?? '';
    if (!path || !posting.title) continue;
    const last = path.split('/').pop() ?? '';
    const location = clean(posting.locationsText);
    jobs.push({
      // The requisition id that ends the path survives a title change; the rest of the path does not.
      sourceId: last.includes('_') ? last.slice(last.lastIndexOf('_') + 1) : last,
      url: base + path,
      title: clean(posting.title),
      locationRaw: /^\d+ locations?$/i.test(location) ? undefined : location || undefined,
      postedAt: postedFromText(posting.postedOn, today),
      partial: true,
    });
  }
  return jobs;
}

export function parseDetail(data: any, job: RawJob): RawJob {
  const info = data?.jobPostingInfo;
  if (!info || typeof info.jobDescription !== 'string') structureChanged('workday: no jobPostingInfo.jobDescription');
  const extra: string[] = Array.isArray(info.additionalLocations) ? info.additionalLocations : [];
  return {
    ...job,
    partial: false,
    title: clean(info.title) || job.title,
    descriptionHtml: info.jobDescription,
    locationRaw: [info.location, ...extra].filter(Boolean).join('; ') || job.locationRaw,
    postedAt: /^\d{4}-\d{2}-\d{2}/.test(info.startDate ?? '') ? info.startDate.slice(0, 10) : job.postedAt,
    closesAt: /^\d{4}-\d{2}-\d{2}/.test(info.endDate ?? '') ? info.endDate.slice(0, 10) : undefined,
    typeRaw: clean(info.timeType) || undefined,
    reqId: clean(info.jobReqId) || undefined,
  };
}

/** Public address of the career site. Tenants on the shared myworkdaysite.com host live under /recruiting/. */
export function siteBase(params: Record<string, any>): string {
  return /myworkdaysite\.com$/.test(params.host)
    ? `https://${params.host}/recruiting/${params.tenant}/${params.site}`
    : `https://${params.host}/${params.site}`;
}

export const adapter: Adapter = {
  name: 'workday',
  async list(ctx) {
    const { host, tenant, site } = ctx.params;
    const api = `https://${host}/wday/cxs/${tenant}/${site}/jobs`;
    const base = siteBase(ctx.params);
    const today = torontoToday();
    const jobs: RawJob[] = [];
    let total = 0;
    for (let offset = 0; offset < 4000; offset += PAGE) {
      const res = await ctx.http.postJson(api, { appliedFacets: {}, limit: PAGE, offset, searchText: '' });
      const data = parseJson(res.text, 'workday list');
      if (offset === 0) total = Number(data.total) || 0; // later pages report 0
      const page = parseList(data, base, today);
      jobs.push(...page);
      if (page.length < PAGE || jobs.length >= total) break;
    }
    return { jobs, reportedTotal: total, evidence: `api total=${total}` };
  },
  async detail(ctx, job) {
    const { host, tenant, site } = ctx.params;
    const path = job.url.slice(siteBase(ctx.params).length);
    const res = await ctx.http.get(`https://${host}/wday/cxs/${tenant}/${site}${path}`, { headers: { accept: 'application/json' } });
    return parseDetail(parseJson(res.text, 'workday detail'), job);
  },
};
