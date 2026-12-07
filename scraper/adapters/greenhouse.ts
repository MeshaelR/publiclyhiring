// Greenhouse job boards: the public Job Board API, one request for every posting with its text.
//   https://boards-api.greenhouse.io/v1/boards/<board>/jobs?content=true → { jobs: [...], meta: { total } }
//
// params: { board: "realestatecouncilofontario" }

import { instantToDate } from '../normalize/dates.ts';
import { decodeEntities } from '../normalize/sanitize.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, parseJson, structureChanged } from './util.ts';

export function parseJobs(data: any): RawJob[] {
  if (!data || !Array.isArray(data.jobs)) structureChanged('greenhouse: no jobs array');
  const jobs: RawJob[] = [];
  for (const posting of data.jobs) {
    const id = clean(posting?.id);
    const url = clean(posting?.absolute_url);
    const title = clean(posting?.title);
    if (!id || !url || !title) continue;
    const content = typeof posting.content === 'string' ? posting.content : '';
    const departments: string[] = (Array.isArray(posting.departments) ? posting.departments : []).map((d: any) => clean(d?.name)).filter(Boolean);
    const offices: string[] = (Array.isArray(posting.offices) ? posting.offices : []).map((o: any) => clean(o?.location) || clean(o?.name)).filter(Boolean);
    jobs.push({
      sourceId: id,
      url,
      title,
      // The API escapes the posting's HTML once.
      descriptionHtml: /&lt;/.test(content) && !/<\w+[^>]*>/.test(content) ? decodeEntities(content) : content,
      locationRaw: clean(posting.location?.name) || offices.join('; ') || undefined,
      department: departments.join(' | ') || undefined,
      reqId: clean(posting.requisition_id) || undefined,
      postedAt: instantToDate(posting.first_published) ?? undefined,
      closesAt: instantToDate(posting.application_deadline) ?? undefined,
    });
  }
  return jobs;
}

export const adapter: Adapter = {
  name: 'greenhouse',
  async list(ctx) {
    const res = await ctx.http.get(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ctx.params.board)}/jobs?content=true`, { headers: { accept: 'application/json' } });
    const data = parseJson(res.text, 'greenhouse jobs');
    const jobs = parseJobs(data);
    const total = Number(data?.meta?.total);
    return Number.isFinite(total)
      ? { jobs, reportedTotal: total, evidence: `api total=${total}` }
      : { jobs, evidence: `api returned ${jobs.length} job(s)` };
  },
};
