// SmartRecruiters career pages: https://careers.smartrecruiters.com/<company>. An employer shows its postings
// either grouped by location (the first few of each group in the page, the rest behind the group's "more jobs"
// link, <company>/api/more?page=N&location=…) or as one list that grows the same way (api/more?page=N).
// Each posting has a public page on jobs.smartrecruiters.com with the text and structured pay and dates.
// The SmartRecruiters API host is not used: its robots.txt disallows it.
//
// params: { company: "WilliamOslerHealthSystem1" }

import { instantToDate } from '../normalize/dates.ts';
import type { Adapter, AdapterContext, RawJob } from '../types.ts';
import { clean, loadHtml, structureChanged } from './util.ts';

const ORIGIN = 'https://careers.smartrecruiters.com';
const EMPTY = /(?:no|aren.t any|are not any) (?:open |current |available )?(?:positions|jobs|job openings|openings|opportunities|vacancies)/i;

/** Posting id: the number that starts the last path segment of a posting link. */
const postingId = (url: string) => /\/(\d{6,})(?:-[^/?#]*)?(?:[?#]|$)/.exec(url)?.[1] ?? '';

export interface Group {
  /** The group's heading, e.g. "Brampton, Canada". */
  place: string;
  /** How many postings the page says the group holds; undefined for a plain list, which does not say. */
  total?: number;
  jobs: RawJob[];
  /** The group's "more jobs" link: path and the filter it carries. */
  more?: { path: string; type: string; value: string };
}

/** Postings in a run of list items: a group on the page, or what a "more jobs" request returns. */
export function parseItems(html: string, place?: string): RawJob[] {
  const $ = loadHtml(html);
  const jobs: RawJob[] = [];
  $('li.opening-job a[href]').each((_, node) => {
    const link = $(node);
    const url = String(link.attr('href') ?? '').split('?')[0];
    const sourceId = postingId(url);
    const title = clean(link.find('.job-title').first().text());
    if (!sourceId || !title) return;
    // aria-label: "<title> - <reference>"; the reference is missing ("undefined") on some postings.
    const label = clean(link.attr('aria-label'));
    const reference = label.startsWith(title) ? label.slice(title.length).replace(/^\s*-\s*/, '') : '';
    // A plain list gives each posting's place and department; a grouped one gives its job type.
    const listed = link.find('ul.job-list li.job-desc').toArray().map((item) => clean($(item).text()));
    jobs.push({
      sourceId,
      url,
      title,
      reqId: reference && reference !== 'undefined' ? reference : undefined,
      typeRaw: listed.length ? undefined : clean(link.find('.job-desc').first().text()) || undefined,
      locationRaw: place ?? (listed[0] || undefined),
      department: listed[1] || undefined,
      partial: true,
    });
  });
  return jobs;
}

export interface CareersPage {
  groups: Group[];
  /** How many pages of groups there are (the first is in the page itself). */
  groupPages: number;
  /** Where further pages of groups come from. */
  morePath?: string;
  /** The page's own wording when nothing is posted. */
  emptyNotice?: string;
}

export function parsePage(html: string): CareersPage {
  const $ = loadHtml(html);
  const groups: Group[] = [];
  $('section.js-group').each((_, node) => {
    const section = $(node);
    const place = clean(section.find('.opening-title').first().text());
    const more = section.find('a.js-more[data-more]').first();
    const jobs = parseItems($.html(section), place || undefined);
    groups.push({
      place,
      total: Number(section.attr('data-qty')) || jobs.length,
      jobs,
      more: more.length
        ? { path: String(more.attr('data-more')), type: String(more.attr('data-type') ?? 'location'), value: decodeURIComponent(String(more.attr('data-value') ?? '')) }
        : undefined,
    });
  });
  const loader = $('.js-openings-load').first();
  // The plain layout: one list, itself the thing that loads more.
  $('section.opening--listed ul.js-openings-load').each((_, node) => {
    const list = $(node);
    const path = list.attr('data-more');
    groups.push({ place: '', jobs: parseItems($.html(list)), more: path ? { path, type: '', value: '' } : undefined });
  });
  if (groups.length && groups.every((group) => group.total === undefined)) return { groups, groupPages: 1 };
  let emptyNotice: string | undefined;
  if (!groups.length) {
    // Posting links without recognisable groups mean the layout changed, not that nothing is posted.
    if ($('a[href*="jobs.smartrecruiters.com/"]').length) structureChanged('smartrecruiters: page has posting links but no location groups');
    emptyNotice = EMPTY.exec(clean($('body').text()))?.[0];
    if (!emptyNotice) structureChanged('smartrecruiters: page has no postings and does not say that none are open');
  }
  return { groups, groupPages: Number(loader.attr('data-groups-pages')) || 1, morePath: loader.attr('data-more') || undefined, emptyNotice };
}

/** A posting's public page. */
export function parsePosting(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const meta = (name: string) => clean($(`meta[itemprop="${name}"]`).first().attr('content'));
  // The "Company Description" block is the same paragraph on every posting: left out.
  const sections = $('.job-sections section.job-section').toArray()
    .filter((node) => $(node).attr('id') !== 'st-companyDescription')
    .map((node) => {
      const heading = clean($(node).find('h2.title').first().text());
      const body = $(node).find('.wysiwyg').first().html() ?? '';
      return clean(body) ? `${heading ? `<h3>${heading}</h3>\n` : ''}${body}` : '';
    })
    .filter(Boolean);
  if (!sections.length) structureChanged('smartrecruiters: posting page has no job sections');
  const details = $('ul.job-details li.job-detail').toArray().map((node) => clean($(node).text()));
  const department = details.find((text) => /^department\s*:/i.test(text))?.replace(/^department\s*:\s*/i, '');
  const min = meta('minValue');
  const max = meta('maxValue');
  const unit = meta('unitText').toLowerCase();
  const address = [meta('addressLocality'), meta('addressRegion')].filter(Boolean).join(', ');
  return {
    ...job,
    partial: false,
    title: clean($('h1.job-title').first().text()) || job.title,
    descriptionHtml: sections.join('\n'),
    locationRaw: address || job.locationRaw,
    typeRaw: clean($('[itemprop="employmentType"]').first().text()) || job.typeRaw,
    department: department || job.department,
    salaryRaw: min ? `$${min}${max && max !== min ? ` to $${max}` : ''}${unit ? ` per ${unit}` : ''}` : job.salaryRaw,
    postedAt: instantToDate(meta('datePosted')) ?? job.postedAt,
    closesAt: instantToDate(meta('validThrough')) ?? job.closesAt,
  };
}

/** Follows a group's "more jobs" link until the group is complete. */
async function restOf(ctx: AdapterContext, group: Group): Promise<RawJob[]> {
  const found: RawJob[] = [];
  const seen = new Set(group.jobs.map((job) => job.sourceId));
  for (let page = 1; group.more && seen.size < (group.total ?? Infinity) && page <= 80; page++) {
    const query = new URLSearchParams({ search: '', page: String(page), ...(group.more.type ? { [group.more.type]: group.more.value } : {}) });
    const res = await ctx.http.get(`${ORIGIN}${group.more.path}?${query}`);
    const fresh = parseItems(res.text, group.place || undefined).filter((job) => !seen.has(job.sourceId));
    if (!fresh.length) break;
    for (const job of fresh) seen.add(job.sourceId);
    found.push(...fresh);
  }
  return found;
}

export const adapter: Adapter = {
  name: 'smartrecruiters',
  async list(ctx) {
    const company = encodeURIComponent(String(ctx.params.company));
    const first = parsePage((await ctx.http.get(`${ORIGIN}/${company}`)).text);
    const groups = [...first.groups];
    for (let page = 1; page < first.groupPages && first.morePath && page <= 40; page++) {
      const res = await ctx.http.get(`${ORIGIN}${first.morePath}?page=${page}`);
      groups.push(...parsePage(`<body>${res.text}</body>`).groups);
    }
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let stated: number | undefined = 0;
    for (const group of groups) {
      stated = stated === undefined || group.total === undefined ? undefined : stated + group.total;
      for (const job of [...group.jobs, ...(await restOf(ctx, group))]) {
        if (seen.has(job.sourceId)) continue;
        seen.add(job.sourceId);
        jobs.push(job);
      }
    }
    if (first.emptyNotice) return { jobs, evidence: `page says "${first.emptyNotice}"` };
    if (stated === undefined) return { jobs, evidence: `page lists ${jobs.length} posting(s)` };
    return { jobs, reportedTotal: stated, evidence: `page lists ${stated} posting(s) in ${groups.length} location group(s)` };
  },
  async detail(ctx, job) {
    return parsePosting((await ctx.http.get(job.url)).text, job);
  },
};
