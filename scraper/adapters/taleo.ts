// Oracle Taleo Business Edition career sites (tre.tbe.taleo.net/tre01/ats/careers/v2/…?org=<ORG>&cws=<N>).
//
// List: the career site's own RSS job feed — every open requisition of one career site in a single request,
// with title, requisition id, location, department and posting date (the site's HTML search pages 10 at a
// time through a session):
//   <base>/ats/servlet/Rss?org=<ORG>&cws=<N>&WebPage=SRCHR&WebVersion=0&_rss_version=2
// Detail: the posting page. Besides the text it shows the fields each employer adds (closing date, employment
// status, salary range…), which the feed leaves out. If a posting page is not in the expected layout the
// feed's own text is used instead.
//
// params: { org: "TOWNOFOA", cws: 43 | [37, 40], base?: "https://tre.tbe.taleo.net/tre01" }
// Use the public career site only: employers usually run a second, "internal" site for current staff.

import { instantToDate, parseDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, loadHtml, loadXml, queryParam, structureChanged } from './util.ts';

const DEFAULT_BASE = 'https://tre.tbe.taleo.net/tre01';

/** ISO date from a short field. Numeric dates are used only when their order is certain. */
function fieldDate(value: string, label = ''): string | undefined {
  const text = clean(value);
  const numeric = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  if (numeric) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])];
    const year = numeric[3].length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
    const dayFirst = /dd\W*mm/i.test(label) || a > 12;
    const monthFirst = /mm\W*dd/i.test(label) || b > 12;
    if (dayFirst === monthFirst) return undefined;
    const [day, month] = dayFirst ? [a, b] : [b, a];
    if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  if (!/[a-z]{3}/i.test(text) || !/\b20\d{2}\b/.test(text)) return undefined; // needs a month name and a year
  return parseDate(text) ?? undefined;
}

export function parseFeed(xml: string): RawJob[] {
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml)) structureChanged('taleo: feed is not RSS');
  const $ = loadXml(xml);
  const jobs: RawJob[] = [];
  $('channel > item').each((_, node) => {
    const item = $(node);
    const raw = (name: string) => item.children().filter((_, child) => (child as any).tagName === name).first().text();
    const field = (name: string) => clean(raw(name));
    const link = field('link');
    const rid = field('taleo:reqId') || queryParam(link, 'rid');
    const title = field('title');
    if (!rid || !link || !title) return;
    const place = field('taleo:location');
    const city = field('taleo:locationCity');
    const where = [place, city && !place.toLowerCase().includes(city.toLowerCase()) ? [city, field('taleo:locationState')].filter(Boolean).join(', ') : ''];
    jobs.push({
      sourceId: rid,
      // The feed links the legacy address, which redirects to the career site's own posting page.
      url: link.replace('/careers/requisition.jsp?', '/careers/v2/viewRequisition?'),
      title,
      descriptionHtml: raw('taleo:html-description') || raw('description') || undefined,
      locationRaw: where.filter(Boolean).join(', ') || undefined,
      department: field('taleo:department') || undefined,
      postedAt: instantToDate(field('pubDate')) ?? undefined,
      partial: true,
    });
  });
  return jobs;
}

/** `feedHtml` is the feed's copy of the posting text, used when the page is not in the expected layout. */
export function parseDetail(html: string, job: RawJob, feedHtml?: string): RawJob {
  const $ = loadHtml(html);
  const well = $('.oracletaleocwsv2-job-description').first();
  const main = well.closest('[class*="col-md-4"]').nextAll('[class*="col-md-8"]').first();
  if (!well.length || !main.length) {
    if (feedHtml) return { ...job, descriptionHtml: feedHtml, partial: false };
    return structureChanged('taleo: posting page has no job header or body');
  }

  const fields: [string, string][] = [];
  const line = (label: string, value: string) => $('<p></p>').append($('<strong></strong>').text(`${label}: `)).append(value);
  const header = $('<div></div>');
  well.find('.row > div').each((_, cell) => {
    const label = clean($(cell).children('span.small').first().text()).replace(/\s*:\s*$/, '');
    const value = clean($(cell).children('strong').first().text());
    if (!label || !value) return;
    fields.push([label, value]);
    header.append(line(label, value));
  });
  main.find('.cws-V2-reqfield').each((_, row) => {
    const label = clean($(row).find('.cws-V2-reqfieldcell-right').first().text()).replace(/\s*:\s*$/, '');
    const value = clean($(row).find('.cws-V2-reqfieldcell-left').first().text());
    if (label && value) {
      fields.push([label, value]);
      $(row).replaceWith(line(label, value));
    } else {
      $(row).remove();
    }
  });
  main.find('script,style,link,button,a.btn,.social-share-plugin,.oracletaleocwsv2-btn-grouped').remove();

  let body = main.html() ?? '';
  // A page with nothing but the header fields: fall back to the feed's text.
  if (clean(main.text()).length < 200 && feedHtml) body += feedHtml;
  if (!fields.length && clean(main.text()).length < 200 && !feedHtml) structureChanged('taleo: posting page has no fields or text');

  const all = (pattern: RegExp) => fields.filter(([label]) => pattern.test(label));
  const first = (pattern: RegExp) => all(pattern)[0]?.[1];
  const closing = all(/clos|deadline/i).map(([label, value]) => fieldDate(value, label)).find(Boolean);
  const types = [...new Set(all(/employment (?:status|type)|job (?:type|duration|status)|position type|permanent|^status$/i).map(([, value]) => value))];
  const salary = first(/salary|pay (?:range|rate|band)|wage|compensation|hourly rate/i);
  const payType = first(/^pay type$/i);
  return {
    ...job,
    partial: false,
    descriptionHtml: (header.html() ?? '') + body,
    closesAt: closing ?? job.closesAt,
    typeRaw: types.join(', ') || job.typeRaw,
    salaryRaw: salary ? [salary, payType].filter(Boolean).join(' ') : job.salaryRaw,
    reqId: first(/^(?:req(?:uisition)?\.? ?(?:#|id|no\.?|number)?|job (?:code|id|number)|position (?:id|number)|posting (?:id|number)|competition(?: #| number)?|id)$/i) ?? job.reqId,
    department: first(/^(?:department|division|faculty)/i) ?? job.department,
    // The feed's location usually names the city as well ("King Campus, King City, ON"); keep it when present.
    locationRaw: job.locationRaw ?? first(/^location/i),
  };
}

/** Feed text of the postings listed in this run, for `detail` to fall back on. */
const feedText = new Map<string, string>();

export const adapter: Adapter = {
  name: 'taleo',
  async list(ctx) {
    const base = String(ctx.params.base ?? DEFAULT_BASE).replace(/\/$/, '');
    const sites: string[] = (Array.isArray(ctx.params.cws) ? ctx.params.cws : [ctx.params.cws]).map(String);
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    const notes: string[] = [];
    for (const cws of sites) {
      const res = await ctx.http.get(`${base}/ats/servlet/Rss?org=${encodeURIComponent(ctx.params.org)}&cws=${cws}&WebPage=SRCHR&WebVersion=0&_rss_version=2`);
      const found = parseFeed(res.text);
      notes.push(`cws ${cws}: feed returned ${found.length} item(s)`);
      for (const { descriptionHtml, ...job } of found) {
        if (seen.has(job.sourceId)) continue;
        seen.add(job.sourceId);
        if (descriptionHtml) feedText.set(`${ctx.employer.id}:${job.sourceId}`, descriptionHtml);
        jobs.push(job);
      }
    }
    return { jobs, evidence: notes.join('; ') };
  },
  async detail(ctx, job) {
    const key = `${ctx.employer.id}:${job.sourceId}`;
    const res = await ctx.http.get(job.url);
    const full = parseDetail(res.text, job, feedText.get(key));
    feedText.delete(key);
    return full;
  },
};
