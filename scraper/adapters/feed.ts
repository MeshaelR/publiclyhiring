// RSS / Atom feeds of job postings (WordPress job boards, college and hospital feeds).
//
//   url        feed URL, or an array of feeds
//   include / exclude   regular expressions tested against "title url"
//   idFrom     regular expression with one capture group applied to the item link (default: guid, else the link)
//   detail     { content, remove?, title?, fields? }: read each posting's page for the full text (see html.ts);
//              without it the feed's own description is used

import { instantToDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { fetchDetail, sourceIdFor, type DetailConfig } from './html.ts';
import { clean, loadXml, structureChanged } from './util.ts';

export interface FeedParams { url: string | string[]; include?: string; exclude?: string; idFrom?: string; detail?: DetailConfig }

export function parseFeed(xml: string, params: Partial<FeedParams> = {}): RawJob[] {
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) structureChanged('feed: not an RSS or Atom document');
  const $ = loadXml(xml);
  const include = params.include ? new RegExp(params.include, 'i') : null;
  const exclude = params.exclude ? new RegExp(params.exclude, 'i') : null;
  const jobs: RawJob[] = [];
  $('item, entry').each((_, node) => {
    const item = $(node);
    const child = (name: string) => item.children().filter((_, el) => (el as any).tagName === name).first();
    const title = clean(child('title').text());
    const link = clean(child('link').text()) || clean(child('link').attr('href')) || clean(child('guid').text());
    if (!title || !/^https?:/i.test(link)) return;
    const probe = `${title} ${link}`;
    if ((include && !include.test(probe)) || (exclude && exclude.test(probe))) return;
    const guid = clean(child('guid').text()) || clean(child('id').text());
    const body = child('content:encoded').text() || child('content').text() || child('description').text() || child('summary').text();
    const job: RawJob = {
      sourceId: params.idFrom ? sourceIdFor(link, params.idFrom) : guid && !/^https?:/i.test(guid) ? guid : sourceIdFor(guid || link),
      url: link,
      title,
      postedAt: instantToDate(clean(child('pubDate').text()) || clean(child('published').text()) || clean(child('updated').text()) || null) ?? undefined,
      categoryRaw: item.children('category').map((_, el) => clean($(el).text())).get().join(', ') || undefined,
    };
    if (params.detail) job.partial = true;
    else job.descriptionHtml = body;
    jobs.push(job);
  });
  return jobs;
}

export const adapter: Adapter = {
  name: 'feed',
  async list(ctx) {
    const params = ctx.params as FeedParams;
    const jobs: RawJob[] = [];
    let items = 0;
    for (const url of Array.isArray(params.url) ? params.url : [params.url]) {
      const res = await ctx.http.get(url);
      const parsed = parseFeed(res.text, params);
      items += (res.text.match(/<(item|entry)[\s>]/g) ?? []).length;
      jobs.push(...parsed);
    }
    return { jobs, evidence: `feed returned ${items} item(s)` };
  },
  async detail(ctx, job) {
    const detail = (ctx.params as FeedParams).detail;
    return detail ? fetchDetail(ctx, job, detail) : { ...job, partial: false };
  },
};
