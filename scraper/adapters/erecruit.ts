// Hospital "eRecruit" career sites. The home page links a feed at <base>/RSS.aspx that carries every open
// posting with its full text. The feed is not valid RSS: an empty <rss> skeleton is followed by a
// <div id="pnlRSS"> holding <h1>title</h1><description>…</description><link>…</link><pubDate>…</pubDate> runs.
// One request per employer.
//
// params: { base: "https://careers.niagarahealth.on.ca/eRecruit" }

import { instantToDate } from '../normalize/dates.ts';
import { decodeEntities } from '../normalize/sanitize.ts';
import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, queryParam, structureChanged } from './util.ts';

const ITEM = /<h1>([\s\S]*?)<\/h1>\s*<description>([\s\S]*?)<\/description>\s*<link>([\s\S]*?)<\/link>(?:\s*<pubDate>([\s\S]*?)<\/pubDate>)?/gi;

const plain = (html: string) => clean(decodeEntities(html.replace(/<[^>]+>/g, ' ')));

export function parseFeed(text: string, base: string): RawJob[] {
  const start = text.search(/<div id="pnlRSS"/i);
  if (start < 0 || !/<rss[\s>]/i.test(text)) structureChanged('erecruit: feed has no pnlRSS block');
  const body = text.slice(start);
  const jobs: RawJob[] = [];
  for (const m of body.matchAll(ITEM)) {
    const description = m[2].trim();
    const sourceId = queryParam(absoluteUrl(plain(m[3]), base + '/'), 'VacancyUID');
    // Built from the base: some sites' feed links drop the application folder and land on the home page.
    const url = `${base}/VacancyDetail.aspx?VacancyUID=${encodeURIComponent(sourceId)}`;
    const title = plain(m[1]);
    if (!sourceId || !title) continue;
    // Postings open with labelled lines: "LOCATION: WELLAND SITE<br>" or "<i>Location:</i> Lakeridge Health Oshawa<br>".
    const lines = description.split(/<br\s*\/?>|<\/?p\b[^>]*>/i).map(plain);
    const field = (...labels: string[]) => {
      for (const line of lines) {
        const hit = /^([A-Za-z ]{3,30}):\s*(.+)$/.exec(line);
        if (hit && labels.includes(hit[1].trim().toLowerCase())) return hit[2].trim();
      }
      return undefined;
    };
    jobs.push({
      sourceId,
      url,
      title,
      descriptionHtml: description,
      locationRaw: field('location'),
      typeRaw: field('status'),
      salaryRaw: field('wage range', 'wage schedule', 'salary range', 'salary'),
      department: field('department'),
      categoryRaw: field('program'),
      reqId: field('vacancy number', 'posting reference'),
      // pubDate is when the vacancy record was made; a re-posted vacancy states its own "POSTING DATE" in the text.
      postedAt: field('posting date') ? undefined : instantToDate(plain(m[4] ?? '')) ?? undefined,
    });
  }
  // Every posting has an <h1>; a count mismatch means the item layout changed.
  const headings = (body.match(/<h1>/gi) ?? []).length;
  if (headings !== jobs.length) structureChanged(`erecruit: feed has ${headings} heading(s) but ${jobs.length} posting(s) were read`);
  return jobs;
}

export const adapter: Adapter = {
  name: 'erecruit',
  async list(ctx) {
    const base = String(ctx.params.base).replace(/\/$/, '');
    const res = await ctx.http.get(`${base}/RSS.aspx`);
    const jobs = parseFeed(res.text, base);
    return { jobs, evidence: `feed returned ${jobs.length} item(s)` };
  },
};
