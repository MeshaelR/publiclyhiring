// Phenom career sites (e.g. careers.omers.com/ca/en). Each page embeds its data as `phApp.ddo = {…}`:
// the search-results page carries 10 postings a page (?from=10&s=1) with the site's total, and a posting page
// carries the full job record with its description.
//
// params: { base: "https://careers.omers.com/ca/en", keep?: { omersOrOxford: ["OMERS"] } }
//   keep: only postings whose list field has one of the given values (a site shared by several brands).

import type { Adapter, RawJob } from '../types.ts';
import { clean, parseJson, structureChanged } from './util.ts';

const PAGE = 10;

/** The `phApp.ddo` object a Phenom page embeds. */
function pageData(html: string, what: string): any {
  const m = /phApp\.ddo\s*=\s*(\{[\s\S]*?\});\s*phApp\./.exec(html);
  if (!m) structureChanged(`phenom: ${what} page has no phApp.ddo data`);
  return parseJson(m[1], `phenom ${what} data`);
}

const dateOnly = (value: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(String(value ?? '')) ? String(value).slice(0, 10) : undefined);

export function parseList(html: string, base: string, keep: Record<string, string[]> = {}): { jobs: RawJob[]; read: number; total: number } {
  const search = pageData(html, 'search')?.eagerLoadRefineSearch;
  const list = search?.data?.jobs;
  if (!Array.isArray(list) || typeof search.totalHits !== 'number') structureChanged('phenom: search data has no jobs array / totalHits');
  const jobs: RawJob[] = [];
  for (const job of list) {
    const title = clean(job?.title);
    if (!job?.jobId || !title) continue;
    if (Object.entries(keep).some(([field, values]) => !values.includes(String(job[field] ?? '')))) continue;
    const places: string[] = Array.isArray(job.multi_location) && job.multi_location.length ? job.multi_location : [job.location];
    jobs.push({
      sourceId: String(job.jobId),
      // Same address the site links to: /job/<id>/<title with punctuation turned into dashes>.
      url: `${base}/job/${encodeURIComponent(job.jobId)}/${title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      title,
      locationRaw: places.map(clean).filter(Boolean).join('; ') || undefined,
      typeRaw: clean(job.type) || undefined,
      categoryRaw: clean(job.category) || undefined,
      reqId: clean(job.reqId) || undefined,
      postedAt: dateOnly(job.postedDate),
      partial: true,
    });
  }
  return { jobs, read: list.length, total: search.totalHits };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const record = pageData(html, 'posting')?.jobDetail?.data?.job;
  if (!record || typeof record.description !== 'string' || !clean(record.description)) structureChanged('phenom: posting data has no job description');
  return {
    ...job,
    partial: false,
    title: clean(record.title) || job.title,
    descriptionHtml: record.description,
    typeRaw: clean(record.type) || job.typeRaw,
    salaryRaw: clean(record.totalBasePayRange) || undefined,
    department: clean(record.businessGroup) || undefined,
    postedAt: dateOnly(record.postedDate) ?? job.postedAt,
  };
}

export const adapter: Adapter = {
  name: 'phenom',
  async list(ctx) {
    const base = String(ctx.params.base).replace(/\/$/, '');
    const keep: Record<string, string[]> = ctx.params.keep ?? {};
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let total = 0;
    let read = 0;
    let repeats = 0; // a posting open in two places can be listed twice
    for (let from = 0; from < 3000; from += PAGE) {
      const res = await ctx.http.get(from === 0 ? `${base}/search-results` : `${base}/search-results?from=${from}&s=1`);
      const page = parseList(res.text, base, keep);
      if (from === 0) total = page.total;
      read += page.read;
      for (const job of page.jobs) {
        if (seen.has(job.sourceId)) {
          repeats++;
          continue;
        }
        seen.add(job.sourceId);
        jobs.push(job);
      }
      if (page.read < PAGE || read >= total) break;
    }
    if (read < total) structureChanged(`phenom: site reports ${total} posting(s) but only ${read} were listed`);
    const filtered = Object.keys(keep).length > 0;
    if (repeats) ctx.log(`${repeats} posting(s) listed more than once`);
    return { jobs, reportedTotal: filtered ? undefined : total - repeats, evidence: `site totalHits=${total}${filtered ? `, ${jobs.length} kept by ${JSON.stringify(keep)}` : ''}` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
