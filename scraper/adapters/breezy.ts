// Breezy HR career portals (<tenant>.breezy.hr). Every portal publishes its open positions as JSON at /json;
// the posting text is on each position's own page.
//
// params: { tenant: "tarion" }

import { instantToDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, loadHtml, parseJson, structureChanged } from './util.ts';

export function parseList(data: any): RawJob[] {
  if (!Array.isArray(data)) structureChanged('breezy: /json did not return an array');
  const jobs: RawJob[] = [];
  for (const position of data) {
    const title = clean(position?.name);
    if (!position?.id || !position.url || !title) continue;
    const places: any[] = Array.isArray(position.locations) && position.locations.length ? position.locations : [position.location];
    const location = places.map((place) => clean(place?.name)).filter(Boolean).join('; ');
    jobs.push({
      sourceId: String(position.id),
      url: String(position.url),
      title,
      locationRaw: location || undefined,
      typeRaw: [position.type?.name, places.some((place) => place?.is_remote) ? 'Remote' : ''].map(clean).filter(Boolean).join(', ') || undefined,
      salaryRaw: clean(position.salary) || undefined,
      department: clean(position.department) || undefined,
      postedAt: instantToDate(position.published_date) ?? undefined,
      partial: true,
    });
  }
  if (data.length > 0 && jobs.length === 0) structureChanged('breezy: positions have no id / url / name');
  return jobs;
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const body = $('div.description').first();
  if (!body.length || !clean(body.text())) structureChanged('breezy: position page has no description block');
  return { ...job, partial: false, descriptionHtml: body.html() ?? '' };
}

export const adapter: Adapter = {
  name: 'breezy',
  async list(ctx) {
    const res = await ctx.http.get(`https://${ctx.params.tenant}.breezy.hr/json`, { headers: { accept: 'application/json' } });
    const jobs = parseList(parseJson(res.text, 'breezy list'));
    return { jobs, evidence: `json returned ${jobs.length} position(s)` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
