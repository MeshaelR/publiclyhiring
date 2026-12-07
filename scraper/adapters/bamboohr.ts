// BambooHR career sites: the JSON the public careers page itself loads.
//   list:   https://<tenant>.bamboohr.com/careers/list          → { meta: { totalCount }, result: [...] }
//   detail: https://<tenant>.bamboohr.com/careers/<id>/detail   → { result: { jobOpening: {...} } }
// Public page: https://<tenant>.bamboohr.com/careers/<id>
//
// params: { tenant: "cityofhamilton" }

import type { Adapter, RawJob } from '../types.ts';
import { clean, parseJson, structureChanged } from './util.ts';

const baseUrl = (tenant: string) => `https://${tenant}.bamboohr.com`;

// BambooHR's work-arrangement code.
const ARRANGEMENT: Record<string, string> = { '1': 'Remote', '2': 'Hybrid' };

function placeOf(location: any, atsLocation?: any): string | undefined {
  const parts = [location?.city, location?.state].map(clean).filter(Boolean);
  if (!parts.length) parts.push(...[atsLocation?.city, atsLocation?.state ?? atsLocation?.province].map(clean).filter(Boolean));
  return parts.join(', ') || undefined;
}

/** "Job ID #31287: Solicitor" → the employer's own number and the bare title. */
function splitTitle(raw: string): { title: string; reqId?: string } {
  const title = clean(raw);
  const numbered = /^job\s*(?:id|no\.?|number)?\s*#?\s*(\d{3,})\s*[:\-–]\s*(.+)$/i.exec(title);
  return numbered ? { title: numbered[2].trim(), reqId: numbered[1] } : { title };
}

function typeOf(opening: any): string | undefined {
  return [clean(opening.employmentStatusLabel), ARRANGEMENT[String(opening.locationType ?? '')]].filter(Boolean).join('; ') || undefined;
}

export function parseList(data: any, base: string): RawJob[] {
  if (!data || !Array.isArray(data.result)) structureChanged('bamboohr: no result array in the careers list');
  const jobs: RawJob[] = [];
  for (const opening of data.result) {
    const id = clean(opening?.id);
    const { title, reqId } = splitTitle(opening?.jobOpeningName ?? '');
    if (!id || !title) continue;
    jobs.push({
      sourceId: id,
      url: `${base}/careers/${id}`,
      title,
      reqId,
      locationRaw: placeOf(opening.location, opening.atsLocation),
      department: clean(opening.departmentLabel) || undefined,
      typeRaw: typeOf(opening),
      partial: true,
    });
  }
  return jobs;
}

export function parseDetail(data: any, job: RawJob): RawJob {
  const opening = data?.result?.jobOpening;
  if (!opening || typeof opening.description !== 'string') structureChanged('bamboohr: no result.jobOpening.description');
  const posted = String(opening.datePosted ?? '');
  return {
    ...job,
    partial: false,
    descriptionHtml: opening.description,
    locationRaw: placeOf(opening.location, opening.atsLocation) ?? job.locationRaw,
    department: clean(opening.departmentLabel) || job.department,
    typeRaw: typeOf(opening) ?? job.typeRaw,
    salaryRaw: clean(opening.compensation) || undefined,
    postedAt: /^\d{4}-\d{2}-\d{2}/.test(posted) ? posted.slice(0, 10) : undefined,
  };
}

export const adapter: Adapter = {
  name: 'bamboohr',
  async list(ctx) {
    const base = baseUrl(String(ctx.params.tenant));
    const res = await ctx.http.get(`${base}/careers/list`, { headers: { accept: 'application/json' } });
    const data = parseJson(res.text, 'bamboohr list');
    const jobs = parseList(data, base);
    const total = Number(data?.meta?.totalCount);
    return Number.isFinite(total)
      ? { jobs, reportedTotal: total, evidence: `api totalCount=${total}` }
      : { jobs, evidence: `api returned ${jobs.length} opening(s)` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(`${baseUrl(String(ctx.params.tenant))}/careers/${job.sourceId}/detail`, { headers: { accept: 'application/json' } });
    return parseDetail(parseJson(res.text, 'bamboohr detail'), job);
  },
};
