// Njoyn (CGI) job boards: https://<host>/<cl>/xweb/xweb.asp?page=joblisting&CLID=<clid>
//
// The list comes from the board's own RSS feed (the "RSS" icon on every Njoyn page):
//   https://<host>/<cl>/net/ResumeProcessing/RssFeedOutput.aspx?CLID=<clid>&lang=1
// It carries job number, title, city and posting date for every open posting in one request.
// The posting page supplies the text and the "tombstone" fields (type, salary, closing date).
//
// params: { host: "tpl.njoyn.com", cl: "CL", clid: 124455 | [..], details?: true, listing?: true }
//
// details: posting pages are fetched only when `details` is true. Most boards answer a first request with a
//   302 to a session URL (xweb.asp?tbtoken=…) that is only valid a moment later: followed instantly it bounces
//   back and forth, followed after a normal one-second pause it loads. The shared fetcher follows redirects
//   without pausing, so on those boards a posting request turns into a burst of redirects. Boards that keep
//   the session in a cookie instead (links carry NTKN=c — Carleton, Sheridan) load directly: set details there.
// listing: a board with no feed ("Missing setup") can be read from its listing page, paged the way the page's
//   own filter form does it. Same redirect caveat, so it is opt-in too.
//
// Some Njoyn hosts answer with a bot check. Nothing here tries to get past one: a challenged feed or listing
// fails the employer (Blocked); a challenged posting page leaves the posting as the feed gave it.

import { instantToDate, parseDate } from '../normalize/dates.ts';
import { ScrapeError } from '../types.ts';
import type { Adapter, AdapterContext, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, loadXml, queryParam, structureChanged } from './util.ts';

export interface NjoynSite { host: string; cl: string; clid: string }

const CHALLENGE = /<title>\s*Radware Page|Verifying your browser before proceeding|perfdrive\.com|captcha-delivery/i;
const EMPTY = /no positions posted which meet your search criteria|no (?:current )?(?:job )?(?:openings|opportunities|positions|postings) (?:are )?(?:currently )?(?:available|posted)/i;

/** True for a bot-check page served in place of the content. */
export const isChallenge = (body: string) => CHALLENGE.test(body.slice(0, 20000));

/** The feed endpoint answers "Missing setup: <clid>" for a board that has no feed. */
export const feedMissing = (body: string) => /^\s*Missing setup\b/i.test(body);

const feedUrl = (site: NjoynSite) => `https://${site.host}/${site.cl}/net/ResumeProcessing/RssFeedOutput.aspx?CLID=${site.clid}&lang=1`;
const listingUrl = (site: NjoynSite) => `https://${site.host}/${site.cl}/xweb/xweb.asp?page=joblisting&CLID=${site.clid}`;
/** The posting's shareable address (the form the site's own share buttons use). */
export const postingUrl = (site: NjoynSite, jobId: string, brid: string) =>
  `https://${site.host}/${site.cl}/xweb/xweb.asp?clid=${site.clid}&page=jobdetails&jobid=${encodeURIComponent(jobId)}&BRID=${encodeURIComponent(brid)}&SBDID=1&LANG=1`;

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

/** "66,488.00 - 72,613.00/Year" → "$66,488.00 - $72,613.00/Year" so the figure reads as money. */
function money(value: string): string {
  if (value.includes('$')) return value;
  return value.replace(/(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{2})(?![\d,])/g, '$$$1');
}

export function parseFeed(xml: string, site: NjoynSite): RawJob[] {
  if (isChallenge(xml)) throw new ScrapeError('Blocked', `njoyn: bot check on the feed of ${site.host}`);
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml)) structureChanged('njoyn: feed is not RSS');
  const $ = loadXml(xml);
  const jobs: RawJob[] = [];
  $('channel > item').each((_, node) => {
    const item = $(node);
    const link = clean(item.children('link').first().text());
    const jobId = queryParam(link, 'jobid');
    const brid = queryParam(link, 'brid');
    if (!jobId || !brid) return;
    let title = clean(item.children('title').first().text());
    // Feed titles lead with the job number: "J1126-0084 - Recreation Program Coordinator".
    if (title.toLowerCase().startsWith(jobId.toLowerCase())) title = title.slice(jobId.length).replace(/^\s*[-–:]\s*/, '');
    if (!title) return;
    const where = [clean(item.attr('CY')), clean(item.attr('ST'))].filter(Boolean).join(', ');
    jobs.push({
      sourceId: jobId,
      url: postingUrl(site, jobId, brid),
      title,
      reqId: jobId,
      locationRaw: where || undefined,
      postedAt: instantToDate(clean(item.children('pubDate').first().text())) ?? undefined,
      partial: true,
    });
  });
  return jobs;
}

export interface NjoynListing {
  jobs: RawJob[];
  /** "Page 1 of N". */
  pages: number;
  /** Where the page's own filter form posts to (relative to the page). */
  formAction: string;
  /** Hidden fields of that form, sent back unchanged apart from the page number. */
  formFields: Record<string, string>;
  /** Set when the page states that nothing is posted. */
  empty: boolean;
}

export function parseListing(html: string, site: NjoynSite): NjoynListing {
  if (isChallenge(html)) throw new ScrapeError('Blocked', `njoyn: bot check on the listing of ${site.host}`);
  if (/Page=Login_\w*Intranet/i.test(html) && html.length < 2000) throw new ScrapeError('Blocked', `njoyn: board ${site.clid} requires sign-in`);
  const $ = loadHtml(html);
  const table = $('#searchtable').first();
  const empty = EMPTY.test(clean($('body').text()));
  if (!table.length && !empty) structureChanged('njoyn: listing has no results table and no "no positions" notice');

  const headers = table.find('thead th').toArray().map((th) => clean($(th).text()).toLowerCase());
  const column = (pattern: RegExp) => headers.findIndex((header) => pattern.test(header));
  const jobs: RawJob[] = [];
  table.find('tbody tr').each((_, row) => {
    const links = $(row).find('a[href]').filter((_, a) => /page=jobdetails/i.test($(a).attr('href') ?? ''));
    if (!links.length) return;
    const href = absoluteUrl(links.first().attr('href'), listingUrl(site));
    const jobId = queryParam(href, 'jobid');
    const brid = queryParam(href, 'brid');
    const cells = $(row).children('td').toArray().map((td) => clean($(td).text()));
    // Columns differ per employer; trust them only when the row lines up with the header.
    const cell = (pattern: RegExp) => (cells.length === headers.length && column(pattern) >= 0 ? cells[column(pattern)] || undefined : undefined);
    // Older boards link the title, newer ones the job number (the title is then the next cell).
    const linked = links.toArray().map((a) => clean($(a).text())).find((text) => text && text !== jobId);
    const title = linked ?? cell(/title|vacancy/) ?? cells.find((text) => text && text !== jobId) ?? '';
    if (!jobId || !brid || !title) return;
    jobs.push({
      sourceId: jobId,
      url: postingUrl(site, jobId, brid),
      title,
      reqId: jobId,
      typeRaw: cell(/type|status/),
      categoryRaw: cell(/categor/),
      department: cell(/department|branch/),
      locationRaw: cell(/city|location/),
      postedAt: fieldDate(cell(/posted|posting/) ?? ''),
      closesAt: fieldDate(cell(/clos/) ?? ''),
      partial: true,
    });
  });
  if (table.length && !jobs.length && !empty) structureChanged('njoyn: results table has no posting rows');

  const form = $('#filterform').first();
  const formFields: Record<string, string> = {};
  form.find('input[type="hidden"][name]').each((_, input) => {
    formFields[$(input).attr('name')!] = $(input).attr('value') ?? '';
  });
  const pages = Number(/Page\s+\d+\s+of\s+(\d+)/i.exec(clean($('body').text()))?.[1] ?? 1);
  return { jobs, pages, formAction: form.attr('action') ?? '', formFields, empty };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  let body = $('form[name="form1"]').first();
  if (!body.length) body = $('.njoynPageContainer').first();
  if (!body.length) structureChanged('njoyn: posting page has no content form');

  // "Tombstone" rows: label + value, in the newer (span) or the older (label) markup.
  const fields: [string, string][] = [];
  const rows = body.find('.tombstonelabel, label.boldText').toArray();
  for (const node of rows) {
    const el = $(node);
    const row = el.closest('.row');
    const label = clean(el.text()).replace(/\s*:\s*$/, '');
    const value = clean(el.hasClass('tombstonelabel') ? row.find('.tombstonevalue').first().text() : el.nextAll('label').first().text());
    if (label && value) fields.push([label, value]);
    const line = label && value ? $('<p></p>').append($('<strong></strong>').text(`${label}: `)).append(value) : null;
    if (row.length && row.find('.tombstonelabel, label.boldText').length === 1) {
      if (line) row.replaceWith(line);
      else row.remove();
    }
  }
  if (!fields.length && clean(body.text()).length < 200) structureChanged('njoyn: posting page has no job fields or text');

  body.find('script,style,noscript,input,button,select,textarea,.donotprint,#agreementsection,.a2a_kit,#rssfeedcontrol,#sizecontroldiv,#printerfriendlycontrol').remove();
  body.find('a[href*="RssFeedParameters"], a[href*="page=disclaimer"]').remove();

  const pick = (pattern: RegExp) => fields.find(([label]) => pattern.test(label));
  const value = (pattern: RegExp) => pick(pattern)?.[1];
  const posted = pick(/date posted|posting date|^posted/i);
  const closing = pick(/clos/i);
  const salary = value(/salary|wage|pay (?:rate|range|band)|rate of pay|hourly rate|compensation/i);
  const pageTitle = value(/^(?:job |position )?title$|^vacancy$/i);
  return {
    ...job,
    partial: false,
    // The feed is Windows-1252; a title it garbled is replaced by the page's own.
    title: job.title.includes('�') && pageTitle ? pageTitle : job.title,
    descriptionHtml: body.html() ?? '',
    typeRaw: value(/^(?:job|employment|position) (?:type|status)$|^status$/i) ?? job.typeRaw,
    categoryRaw: value(/categor/i) ?? job.categoryRaw,
    department: value(/^(?:department|branch|division|faculty|program)/i) ?? job.department,
    locationRaw: value(/^(?:city|location|work location|site|campus)/i) ?? job.locationRaw,
    salaryRaw: salary ? money(salary) : job.salaryRaw,
    postedAt: (posted && fieldDate(posted[1], posted[0])) ?? job.postedAt,
    closesAt: (closing && fieldDate(closing[1], closing[0])) ?? job.closesAt,
  };
}

/** Employers whose posting pages answered with a bot check during this run: stop asking. */
const challenged = new Set<string>();

async function listFromListing(ctx: AdapterContext, site: NjoynSite): Promise<{ jobs: RawJob[]; note: string }> {
  const first = await ctx.http.get(listingUrl(site));
  const page = parseListing(first.text, site);
  const jobs = [...page.jobs];
  for (let pn = 2; pn <= Math.min(page.pages, 40); pn++) {
    if (!page.formAction) structureChanged('njoyn: listing has several pages but no filter form');
    const res = await ctx.http.postForm(absoluteUrl(page.formAction, first.url), { ...page.formFields, pn: String(pn) });
    const next = parseListing(res.text, site);
    if (!next.jobs.length) structureChanged(`njoyn: listing page ${pn} of ${page.pages} is empty`);
    jobs.push(...next.jobs);
  }
  return { jobs, note: page.empty && !jobs.length ? 'listing says no positions posted' : `listing ${jobs.length} row(s) on ${page.pages} page(s)` };
}

export const adapter: Adapter = {
  name: 'njoyn',
  async list(ctx) {
    const { host, cl } = ctx.params;
    const clids: string[] = (Array.isArray(ctx.params.clid) ? ctx.params.clid : [ctx.params.clid]).map(String);
    challenged.delete(ctx.employer.id);
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    const notes: string[] = [];
    for (const clid of clids) {
      const site: NjoynSite = { host, cl, clid };
      const feed = await ctx.http.get(feedUrl(site));
      let found: RawJob[];
      if (feedMissing(feed.text)) {
        if (ctx.params.listing !== true) structureChanged(`njoyn: board ${clid} has no RSS feed set up`);
        const listing = await listFromListing(ctx, site);
        found = listing.jobs;
        notes.push(`${clid}: no feed, ${listing.note}`);
      } else {
        found = parseFeed(feed.text, site);
        notes.push(`${clid}: feed returned ${found.length} item(s)`);
      }
      for (const job of found) {
        if (seen.has(job.sourceId)) continue;
        seen.add(job.sourceId);
        jobs.push(ctx.params.details === true ? job : { ...job, partial: false });
      }
    }
    return { jobs, evidence: notes.join('; ') };
  },
  async detail(ctx, job) {
    if (ctx.params.details !== true || challenged.has(ctx.employer.id)) return { ...job, partial: false };
    const res = await ctx.http.get(job.url);
    if (isChallenge(res.text)) {
      challenged.add(ctx.employer.id);
      ctx.log('posting pages are behind a bot check: keeping the feed fields only');
      return { ...job, partial: false };
    }
    return parseDetail(res.text, job);
  },
};
