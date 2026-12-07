// SmartRecruiters career pages: https://careers.smartrecruiters.com/<company>. The page shows the first few
// postings, as one list or grouped by location, and loads the rest from <company>/api/more?page=N — the same
// list items, about fifty at a time, starting again from the top at page 0.
// Each posting has a public page on jobs.smartrecruiters.com with the text and structured pay and dates.
// The SmartRecruiters API host is not used: its robots.txt disallows it.
//
// params: { company: "WilliamOslerHealthSystem1" }

import { instantToDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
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
  /** Where the rest of the list comes from, when the page does not show everything. */
  morePath?: string;
  /** The page's own wording when nothing is posted. */
  emptyNotice?: string;
}

export function parsePage(html: string): CareersPage {
  const $ = loadHtml(html);
  const groups: Group[] = [];
  let morePath: string | undefined;
  $('section.js-group').each((_, node) => {
    const section = $(node);
    const place = clean(section.find('.opening-title').first().text());
    const jobs = parseItems($.html(section), place || undefined);
    groups.push({ place, total: Number(section.attr('data-qty')) || jobs.length, jobs });
    morePath ??= section.find('a.js-more[data-more]').first().attr('data-more');
  });
  // The plain layout: one list, itself the thing that loads more.
  $('section.opening--listed ul.js-openings-load').each((_, node) => {
    const list = $(node);
    groups.push({ place: '', jobs: parseItems($.html(list)) });
    morePath ??= list.attr('data-more');
  });
  let emptyNotice: string | undefined;
  if (!groups.length) {
    // Posting links without recognisable groups mean the layout changed, not that nothing is posted.
    if ($('a[href*="jobs.smartrecruiters.com/"]').length) structureChanged('smartrecruiters: page has posting links but no location groups');
    emptyNotice = EMPTY.exec(clean($('body').text()))?.[0];
    if (!emptyNotice) structureChanged('smartrecruiters: page has no postings and does not say that none are open');
  }
  return { groups, morePath: morePath && /\/api\/more$/.test(morePath) ? morePath : undefined, emptyNotice };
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

export const adapter: Adapter = {
  name: 'smartrecruiters',
  async list(ctx) {
    const company = encodeURIComponent(String(ctx.params.company));
    const page = parsePage((await ctx.http.get(`${ORIGIN}/${company}`)).text);
    const jobs = new Map<string, RawJob>();
    let stated: number | undefined = 0;
    for (const group of page.groups) {
      stated = stated === undefined || group.total === undefined ? undefined : stated + group.total;
      for (const job of group.jobs) if (!jobs.has(job.sourceId)) jobs.set(job.sourceId, job);
    }
    // The full list, a page at a time, until a page brings nothing new.
    for (let n = 0; page.morePath && n <= 80 && (stated === undefined || jobs.size < stated); n++) {
      const res = await ctx.http.get(`${ORIGIN}${page.morePath}?search=&page=${n}`);
      const items = parseItems(res.text);
      const fresh = items.filter((job) => !jobs.has(job.sourceId));
      for (const job of fresh) jobs.set(job.sourceId, job);
      if (!items.length || (n > 0 && !fresh.length)) break;
    }
    const list = [...jobs.values()];
    if (page.emptyNotice) return { jobs: list, evidence: `page says "${page.emptyNotice}"` };
    if (stated === undefined) return { jobs: list, evidence: `page lists ${list.length} posting(s)` };
    return { jobs: list, reportedTotal: stated, evidence: `page lists ${stated} posting(s) in ${page.groups.length} location group(s)` };
  },
  async detail(ctx, job) {
    return parsePosting((await ctx.http.get(job.url)).text, job);
  },
};
