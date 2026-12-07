// AppOne / myStaffingPro job search screens (the list an employer embeds from www2.appone.com). With
// &results=yes the search page shows every open position grouped by category; each posting page is a table
// of labelled rows (Open Date, Work type, Posting Close Date, Description…).
//
// params: { serverVar: "hollandbloorview.appone.com" }

import type { Adapter, RawJob } from '../types.ts';
import { clean, loadHtml, queryParam, structureChanged } from './util.ts';

/** "12/2/2026" (month first) → ISO date. */
function mdy(text: string | undefined): string | undefined {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/.exec((text ?? '').trim());
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : undefined;
}

export function parseList(html: string): { jobs: RawJob[]; total: number } {
  const $ = loadHtml(html);
  const found = /(\d+)\s+positions?\s+found/i.exec(clean($('#cphBody_tdFoundText').text()));
  if (!found) structureChanged('appone: results page has no "positions found" line');
  const jobs: RawJob[] = [];
  let category = '';
  $('table.list tr').each((_, node) => {
    const row = $(node);
    if (row.hasClass('listHeader')) {
      category = clean(row.text());
      return;
    }
    const link = row.find('a[href*="MainInfoReq.asp"]').first();
    const url = (link.attr('href') ?? '').trim();
    const sourceId = queryParam(url, 'R_ID');
    const title = clean(link.text());
    if (!sourceId || !title) return;
    jobs.push({
      sourceId,
      url,
      title,
      locationRaw: clean(row.find('[id*="lblResultsLocation"]').first().text()) || undefined, // "ON, Toronto"
      categoryRaw: category || undefined,
      partial: true,
    });
  });
  const total = Number(found[1]);
  if (total > 0 && jobs.length === 0) structureChanged(`appone: page says ${total} position(s) but no rows were found`);
  return { jobs, total };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const fields = new Map<string, { text: string; html: string }>();
  $('#JobDescription td.smallheader').each((_, node) => {
    const value = $(node).next('td');
    if (value.length) fields.set(clean($(node).text()).toLowerCase(), { text: clean(value.text()), html: value.html() ?? '' });
  });
  const description = fields.get('description');
  if (!description || !description.text) structureChanged('appone: posting page has no Description row');
  const text = (label: string) => fields.get(label)?.text || undefined;
  return {
    ...job,
    partial: false,
    descriptionHtml: description.html,
    categoryRaw: text('category') ?? job.categoryRaw,
    department: text('department'),
    typeRaw: text('work type'),
    salaryRaw: text('salary band') ?? text('salary'),
    reqId: text('req number'),
    postedAt: mdy(text('open date')),
    closesAt: mdy(text('posting close date')),
  };
}

export const adapter: Adapter = {
  name: 'appone',
  async list(ctx) {
    const res = await ctx.http.get(`https://www2.appone.com/Search/Search.aspx?ServerVar=${encodeURIComponent(String(ctx.params.serverVar))}&results=yes`);
    const { jobs, total } = parseList(res.text);
    return { jobs, reportedTotal: total, evidence: `page says ${total} position(s) found` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
