// University Health Network's own careers list (forms.uhn.ca/UHNCareers). The page's grid loads every open
// posting as JSON from the address in its data-url attribute. A posting's link redirects to its public
// SmartRecruiters page, which carries the text and structured dates (the SmartRecruiters API host is not used:
// its robots.txt disallows it).
//
// params: { base?: "https://forms.uhn.ca/UHNCareers", skipBrands?: ["Partner Organization"] }

import type { Adapter, RawJob } from '../types.ts';
import { parsePosting } from './smartrecruiters.ts';
import { absoluteUrl, clean, loadHtml, parseJson, structureChanged } from './util.ts';

const BASE = 'https://forms.uhn.ca/UHNCareers';

/** Where the grid on the careers page gets its rows, and the total the page states. */
export function parsePage(html: string, base: string): { listUrl: string; total: number | undefined } {
  const $ = loadHtml(html);
  const listUrl = absoluteUrl($('data-grid#job-grid').attr('data-url'), base + '/');
  if (!listUrl) structureChanged('uhn: careers page has no job grid with a data-url');
  const total = clean($('#tcnt').attr('value'));
  return { listUrl, total: /^\d+$/.test(total) ? Number(total) : undefined };
}

export function parseList(data: any, base: string, skipBrands: string[] = []): RawJob[] {
  if (!data || !Array.isArray(data.data)) structureChanged('uhn: list response has no data array');
  const jobs: RawJob[] = [];
  for (const row of data.data) {
    const title = clean(row?.name);
    if (!row?.id || !title) continue;
    const brand = clean(row.brand);
    if (skipBrands.some((skip) => brand.toLowerCase().includes(skip.toLowerCase()))) continue;
    jobs.push({
      sourceId: String(row.id),
      url: `${base}/Home/Posting/${row.id}`,
      title,
      locationRaw: clean(row.site) || undefined,
      typeRaw: clean(row.employment) || undefined,
      department: clean(row.department) || undefined,
      categoryRaw: brand && brand !== 'University Health Network' ? brand : undefined,
      reqId: clean(row.refNumber) || undefined,
      partial: true,
    });
  }
  if (data.data.length > 0 && jobs.length === 0 && skipBrands.length === 0) structureChanged('uhn: list rows have no id / name');
  return jobs;
}

/** The SmartRecruiters posting page a UHN posting link lands on. UHN's own list names the hospital site. */
export function parseDetail(html: string, job: RawJob): RawJob {
  const full = parsePosting(html, { ...job, locationRaw: undefined });
  return { ...full, locationRaw: [job.locationRaw, full.locationRaw?.split(',')[0]].filter(Boolean).join(', ') || undefined };
}

export const adapter: Adapter = {
  name: 'uhn',
  async list(ctx) {
    const base = String(ctx.params.base ?? BASE).replace(/\/$/, '');
    const page = await ctx.http.get(`${base}/`);
    const { listUrl, total } = parsePage(page.text, base);
    const res = await ctx.http.get(listUrl, { headers: { accept: 'application/json' } });
    const data = parseJson(res.text, 'uhn list');
    const jobs = parseList(data, base, ctx.params.skipBrands ?? []);
    const skipped = data.data.length - jobs.length;
    if (skipped) ctx.log(`${skipped} posting(s) left out (other brands or unusable rows)`);
    return { jobs, reportedTotal: skipped ? undefined : total, evidence: `list returned ${data.data.length} row(s); page says ${total ?? '?'}` };
  },
  async detail(ctx, job) {
    // The link redirects to jobs.smartrecruiters.com; the fetch layer checks that host's robots.txt on the way.
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
