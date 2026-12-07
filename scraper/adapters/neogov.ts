// NEOGOV career pages on the Canadian host (gjobs.neogov.ca/careers/<agency>). The page fills its job table
// from an HTML fragment at /careers/home/index?agency=…&page=N (10 postings a page); each posting has its own page.
//
// params: { agency: "loyalistcollege", host?: "gjobs.neogov.ca" }

import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, structureChanged } from './util.ts';

/** "12/01/26" or "12/9/2026 11:59 PM Eastern" (month first) → ISO date. */
function mdy(text: string): string | undefined {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(text.trim());
  if (!m) return undefined;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

export function parseList(html: string, base: string): { jobs: RawJob[]; total: number } {
  const $ = loadHtml(html);
  const count = clean($('#job-postings-number').first().text());
  if (!/^\d+$/.test(count)) structureChanged('neogov: no "job postings found" count in the list fragment');
  const jobs: RawJob[] = [];
  $('table tbody tr').each((_, node) => {
    const row = $(node);
    const head = row.find('.job-table-title').first();
    const link = head.find('a.item-details-link').first();
    const sourceId = clean(head.attr('data-job-id'));
    const url = absoluteUrl(link.attr('href'), base);
    const title = clean(link.text());
    if (!sourceId || !url || !title) return;
    const cell = (name: string) => clean(row.find(`td.job-table-${name}`).first().text()) || undefined;
    jobs.push({
      sourceId,
      url,
      title,
      locationRaw: cell('location'),
      typeRaw: cell('type'),
      salaryRaw: cell('salary'),
      department: cell('department'),
      categoryRaw: cell('examtype'),
      reqId: cell('jobnumber'),
      postedAt: mdy(cell('posted') ?? ''),
      closesAt: mdy(cell('closing') ?? ''), // "Continuous" → undefined
      partial: true,
    });
  });
  const total = Number(count);
  if (total > 0 && jobs.length === 0) structureChanged(`neogov: list says ${total} posting(s) but no table rows were found`);
  return { jobs, total };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const body = $('#details-info').first();
  if (!body.length || !clean(body.text())) structureChanged('neogov: no #details-info block on the posting page');
  const term = (label: string) => {
    const block = $('.term-block').filter((_, node) => clean($(node).find('.term-description').text()).toLowerCase() === label).first();
    return clean(block.find('p').first().text());
  };
  return {
    ...job,
    partial: false,
    title: clean($('.entity-details-container h1.title, h1.title').first().text()) || job.title,
    descriptionHtml: body.html() ?? '',
    locationRaw: term('location') || job.locationRaw,
    typeRaw: [term('job type') || job.typeRaw, term('length of term')].filter(Boolean).join(', ') || undefined,
    salaryRaw: term('salary') || job.salaryRaw,
    postedAt: mdy(term('opening date')) ?? job.postedAt,
    closesAt: mdy(term('closing date')) ?? job.closesAt,
  };
}

export const adapter: Adapter = {
  name: 'neogov',
  async list(ctx) {
    const base = `https://${ctx.params.host ?? 'gjobs.neogov.ca'}`;
    const agency = encodeURIComponent(String(ctx.params.agency));
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let total = 0;
    for (let page = 1; page <= 100; page++) {
      const res = await ctx.http.get(`${base}/careers/home/index?agency=${agency}&sort=PositionTitle&isDescendingSort=false&page=${page}`, {
        headers: { 'x-requested-with': 'XMLHttpRequest' },
      });
      const parsed = parseList(res.text, base);
      if (page === 1) total = parsed.total;
      const fresh = parsed.jobs.filter((job) => !seen.has(job.sourceId));
      for (const job of fresh) seen.add(job.sourceId);
      jobs.push(...fresh);
      if (fresh.length === 0 || jobs.length >= total) break;
    }
    return { jobs, reportedTotal: total, evidence: `list says ${total} job posting(s) found` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
