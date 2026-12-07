// SAP SuccessFactors career sites (Recruiting Marketing) publish a Google-Base job feed at /googlefeed.xml
// with the full posting text. One request per employer.
//
// params: { base: "https://careers.brampton.ca", feed?: "/googlefeed.xml",
//           linkIncludes?: "/OttawaPolice/", linkExcludes?: "/OttawaPolice/" }

import { decodeEntities } from '../normalize/sanitize.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, loadXml, structureChanged } from './util.ts';

export function parseGoogleFeed(xml: string): RawJob[] {
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml)) structureChanged('successfactors: feed is not RSS');
  const $ = loadXml(xml);
  const jobs: RawJob[] = [];
  $('channel > item').each((_, node) => {
    const item = $(node);
    const field = (name: string) => clean(item.children().filter((_, child) => (child as any).tagName === name).first().text());
    const location = field('g:location');
    let title = field('title');
    // Titles carry the location in a trailing bracket: "Clerk (BRAMPTON, ON, CA, L6Y4R2)".
    if (location && title.endsWith(`(${location})`)) title = title.slice(0, -location.length - 2).trim();
    const sourceId = field('g:id') || field('guid');
    const url = field('link');
    if (!sourceId || !url || !title) return;
    const description = item.children('description').first().text();
    const jobFunction = field('g:job_function');
    jobs.push({
      sourceId,
      url,
      title,
      // The feed escapes the HTML twice.
      descriptionHtml: /&lt;|&gt;/.test(description) && !/<\w+[^>]*>/.test(description) ? decodeEntities(description) : description,
      locationRaw: location || undefined,
      typeRaw: jobFunction || undefined,
      categoryRaw: jobFunction || undefined,
    });
  });
  return jobs;
}

export const adapter: Adapter = {
  name: 'successfactors',
  async list(ctx) {
    const base = String(ctx.params.base).replace(/\/$/, '');
    const res = await ctx.http.get(base + (ctx.params.feed ?? '/googlefeed.xml'));
    let jobs = parseGoogleFeed(res.text);
    const total = jobs.length;
    if (ctx.params.linkIncludes) jobs = jobs.filter((job) => job.url.includes(ctx.params.linkIncludes));
    if (ctx.params.linkExcludes) jobs = jobs.filter((job) => !job.url.includes(ctx.params.linkExcludes));
    return { jobs, evidence: `feed returned ${total} item(s)` };
  },
};
