// Oracle Taleo Enterprise career sections: https://<host>/careersection/<section>/jobsearch.ftl
//
// The public job-search page comes in two generations and the adapter reads whichever one the section serves:
//  - "faceted" search: the page loads its results from POST /careersection/rest/jobboard/searchjobs?lang=en&portal=<n>
//    (25 per page). The portal number and the column headings are in the page source.
//  - "classic" search: the first ten results are embedded in the page; the page's own "Results per page"
//    control (a form post back to jobsearch.ftl) returns up to 100 in one go, and its pager covers the rest.
// Posting pages (jobdetail.ftl?job=<number>) are the same in both: every field sits in a script call next to
// a list of Taleo's own field names, which is what parseDetail reads.
//
// params: { host: "hhsc.taleo.net", section: "2" | ["a", "b"], portal?: "8216760849", lang?: "en",
//           locationPrefix?: "Toronto" }   (put before listed locations that are bare campus names, e.g. "Lakeshore Campus")

import type { Adapter, AdapterContext, RawJob } from '../types.ts';
import { clean, loadHtml, parseJson, structureChanged } from './util.ts';

const MAX_PAGES = 60;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "Dec 4, 2026, 12:00:00 AM", "December 21, 2026" or "12/4/26" (month first) → ISO date. */
export function taleoDate(text: string | undefined): string | undefined {
  const value = clean(text);
  const named = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(20\d{2})\b/.exec(value);
  if (named) {
    const month = MONTHS.indexOf(named[1].toLowerCase()) + 1;
    return month ? `${named[3]}-${pad(month)}-${pad(Number(named[2]))}` : undefined;
  }
  const numeric = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|20\d{2})\b/.exec(value);
  if (!numeric || Number(numeric[1]) > 12 || Number(numeric[2]) > 31) return undefined;
  return `${numeric[3].length === 2 ? '20' + numeric[3] : numeric[3]}-${pad(Number(numeric[1]))}-${pad(Number(numeric[2]))}`;
}

// Values are escaped the way JavaScript's escape() does it for ASCII punctuation; other characters are literal.
const unescapeValue = (value: string) => value.replace(/%([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))).replace(/\\([:\\])/g, '$1');
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The string literals of a JavaScript array that starts at `from` (just after its "["). */
function stringArray(source: string, from: number): string[] {
  const values: string[] = [];
  let i = from;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ']') return values;
    if (ch !== "'") { i++; continue; }
    let end = i + 1;
    while (end < source.length && source[end] !== "'") end += source[end] === '\\' ? 2 : 1;
    values.push(source.slice(i + 1, end));
    i = end + 1;
  }
  return structureChanged('taleo-enterprise: unterminated value list');
}

export interface FtlField { name: string; element: string; value: string }

/** Field names (Taleo's "reqlistitem.title" …) and page element ids of one list on a classic Taleo page. */
function listLayout(html: string, face: string, list: string): { names: string[]; elements: string[] } {
  const start = html.indexOf(`${list}: {`, html.indexOf(`${face}: {`));
  const names = start < 0 ? -1 : html.indexOf('_hlid: [', start);
  const elements = start < 0 ? -1 : html.indexOf('_hles: [', start);
  if (names < 0 || elements < 0) structureChanged(`taleo-enterprise: no field layout for ${list}`);
  const layout = { names: stringArray(html, names + 8), elements: stringArray(html, elements + 8) };
  if (!layout.names.length || layout.names.length !== layout.elements.length) structureChanged(`taleo-enterprise: field layout for ${list} is inconsistent`);
  return layout;
}

function toRows(values: string[], layout: { names: string[]; elements: string[] }, what: string): FtlField[][] {
  const width = layout.names.length;
  if (values.length % width) structureChanged(`taleo-enterprise: ${what} has ${values.length} values for rows of ${width}`);
  const rows: FtlField[][] = [];
  for (let at = 0; at < values.length; at += width) {
    rows.push(layout.names.map((name, i) => ({ name, element: layout.elements[i], value: unescapeValue(values[at + i]) })));
  }
  return rows;
}

/** Rows a classic page fills into one of its lists when it loads. */
export function ftlRows(html: string, face: string, list: string): FtlField[][] {
  const layout = listLayout(html, face, list);
  const call = `api.fillList('${face}', '${list}', [`;
  const at = html.indexOf(call);
  if (at < 0) structureChanged(`taleo-enterprise: page does not fill ${list}`);
  return toRows(stringArray(html, at + call.length), layout, list);
}

/** Page-level values (not part of a list): element id → text. Employer-defined field labels live here. */
function interfaceValues(html: string, face: string): Map<string, string> {
  const start = html.indexOf(`${face}: {`);
  const elements = start < 0 ? -1 : html.indexOf('_hles: [', start);
  const call = `api.fillInterface('${face}', [`;
  const at = html.indexOf(call);
  if (elements < 0 || at < 0) return new Map();
  const values = stringArray(html, at + call.length);
  return new Map(stringArray(html, elements + 8).map((element, i): [string, string] => [element, unescapeValue(values[i] ?? '')]));
}

const first = (row: FtlField[], name: string) => clean(row.find((field) => field.name === `reqlistitem.${name}` && field.value)?.value);
const hidden = (html: string, name: string) => loadHtml(html)(`input[name="${name}"]`).first().attr('value');

function classicJob(row: FtlField[], detailBase: string): RawJob | null {
  const number = first(row, 'contestnumber');
  const title = first(row, 'title');
  if (!number || !title) return null;
  return {
    sourceId: number,
    reqId: number,
    url: `${detailBase}${encodeURIComponent(number)}`,
    title,
    locationRaw: [first(row, 'basiclocations'), first(row, 'extendedlocations')].filter(Boolean).join('; ') || undefined,
    typeRaw: [first(row, 'jobschedule'), first(row, 'jobtype'), first(row, 'employeestatus')].filter(Boolean).join(', ') || undefined,
    department: first(row, 'organization') || undefined,
    categoryRaw: first(row, 'jobfield') || undefined,
    postedAt: taleoDate(first(row, 'postingdate')),
    closesAt: taleoDate(first(row, 'unpostingdate')),
    partial: true,
  };
}

export interface ClassicPage { jobs: RawJob[]; total: number; pageSize: number; page: number }

/** A classic job-search page: the results embedded in it and what its pager says. */
export function parseClassicList(html: string, detailBase: string): ClassicPage {
  if (!/^reqList/.test(hidden(html, 'ftlpageid') ?? '')) structureChanged('taleo-enterprise: not a classic job-search page');
  const total = Number(hidden(html, 'listRequisition.nbElements'));
  const pageSize = Number(hidden(html, 'listRequisition.size'));
  if (!Number.isInteger(total) || !pageSize) structureChanged('taleo-enterprise: job-search page has no result count');
  // An empty section says so in its counter; there is then nothing to look for in the page.
  const rows = total > 0 ? ftlRows(html, 'requisitionListInterface', 'listRequisition') : [];
  const jobs = rows.map((row) => classicJob(row, detailBase)).filter((job) => job !== null);
  if (!jobs.length && total > 0) structureChanged(`taleo-enterprise: page counts ${total} postings but lists none`);
  return { jobs, total, pageSize, page: Number(hidden(html, 'rlPager.currentPage')) || 1 };
}

/** The pager's reply for a later page: "ftlx1!|!ftlPager_processResponse!$!…header…!$!value!|!value…". */
export function parseClassicPagerReply(text: string, searchPageHtml: string, detailBase: string): RawJob[] {
  const parts = text.split('!$!');
  if (!/^ftlx\d+!\|!ftlPager_processResponse$/.test(parts[0] ?? '') || parts.length < 3) structureChanged('taleo-enterprise: pager reply not recognised');
  const layout = listLayout(searchPageHtml, 'requisitionListInterface', 'listRequisition');
  const values = parts[2] === '' ? [] : parts[2].split('!|!');
  return toRows(values, layout, 'pager reply').map((row) => classicJob(row, detailBase)).filter((job) => job !== null);
}

/** Every field of the page's form, as the browser would send it. The bulky replay log is left out. */
export function classicFormFields(html: string): Record<string, string> {
  const $ = loadHtml(html);
  const fields: Record<string, string> = {};
  $('form#ftlform input').each((_, input) => {
    const name = $(input).attr('name');
    const type = ($(input).attr('type') ?? 'text').toLowerCase();
    if (name && !(name in fields) && !['button', 'submit', 'checkbox', 'radio'].includes(type)) fields[name] = $(input).attr('value') ?? '';
  });
  $('form#ftlform select').each((_, select) => {
    const name = $(select).attr('name');
    if (!name || name in fields) return;
    const chosen = $(select).find('option[selected]').first();
    fields[name] = (chosen.length ? chosen : $(select).find('option').first()).attr('value') ?? '';
  });
  delete fields.initialHistory;
  return fields;
}

export interface FacetedSettings { portal: string; headings: string[] }

/** Portal number and result-column headings from a faceted job-search page, or null if it is not one. */
export function parseFacetedSettings(html: string): FacetedSettings | null {
  const portal = /portalNo:\s*'(\d+)'/.exec(html)?.[1];
  if (!portal) return null;
  const $ = loadHtml(html);
  const headings = $('table#jobs thead th').map((_, th) => clean($(th).text())).get();
  // The first column holds icons and the last one the action buttons.
  return { portal, headings: headings.slice(1, -1) };
}

function unpackLocations(value: string): string {
  try {
    const list = JSON.parse(value);
    if (Array.isArray(list)) return list.map((item) => clean(item)).filter(Boolean).join('; ');
  } catch { /* plain text */ }
  return clean(value);
}

export interface FacetedPage { jobs: RawJob[]; total: number; pageSize: number }

/** One page of the faceted search's JSON. `headings` label the cells of each row's `column` array. */
export function parseFacetedList(data: any, headings: string[], detailBase: string): FacetedPage {
  if (!data || !Array.isArray(data.requisitionList) || !data.pagingData) structureChanged('taleo-enterprise: no requisitionList in search reply');
  if (data.careerSectionUnAvailable) structureChanged('taleo-enterprise: career section reports itself unavailable');
  const jobs: RawJob[] = [];
  for (const item of data.requisitionList) {
    const cells: string[] = Array.isArray(item.column) ? item.column.map((cell: unknown) => String(cell ?? '')) : [];
    const number = clean(item.contestNo);
    const title = clean(cells[Number(item.linkedColumn) || 0]);
    if (!number || !title) continue;
    const locationCells: number[] = Array.isArray(item.locationsColumns) ? item.locationsColumns : [];
    const cell = (pattern: RegExp) => clean(cells[headings.findIndex((heading) => pattern.test(heading))]);
    jobs.push({
      sourceId: number,
      reqId: number,
      url: `${detailBase}${encodeURIComponent(number)}`,
      title,
      locationRaw: locationCells.map((index) => unpackLocations(cells[index] ?? '')).filter(Boolean).join('; ') || undefined,
      typeRaw: [cell(/schedule/i), cell(/job type|employee status/i)].filter(Boolean).join(', ') || undefined,
      categoryRaw: cell(/job field|category/i) || undefined,
      department: cell(/organi[sz]ation|department/i) || undefined,
      postedAt: taleoDate(cell(/^posting date|date posted|posted/i)),
      closesAt: taleoDate(cell(/unposting|closing|close date|deadline/i)),
      partial: true,
    });
  }
  return { jobs, total: Number(data.pagingData.totalCount) || 0, pageSize: Number(data.pagingData.pageSize) || 25 };
}

// Fields that are controls, duplicates of the heading, or travel separately.
const PAY_FIELD = /^reqlistitem\.(payvalue|minimumsalary|maximumsalary|payfrequencybasis)$/;
const NOT_BODY = /^reqlistitem\.(no|title|contestnumber|applyemailsubjectapplication|sites|sitesname|siteaddressline\d|sitecity|sitezipcode|sitestate|sitecountry)$/;

/** A posting page (jobdetail.ftl). */
export function parseDetail(html: string, job: RawJob): RawJob {
  const pageId = hidden(html, 'ftlpageid') ?? '';
  if (pageId !== 'requisitionDescriptionPage') {
    structureChanged(`taleo-enterprise: not a posting page (${pageId || clean(loadHtml(html)('title').text()).slice(0, 60) || 'unrecognised'})`);
  }
  const row = ftlRows(html, 'requisitionDescriptionInterface', 'descRequisition')[0];
  const title = row ? first(row, 'title') : '';
  if (!row || !title) structureChanged('taleo-enterprise: posting page carries no posting');

  // Pay arrives with four decimals ("29.2343"); cents are enough.
  const amounts = [first(row, 'payvalue'), first(row, 'maximumsalary')]
    .filter((amount) => /^\d/.test(amount))
    .map((amount) => '$' + (/^\d+\.\d{3,}$/.test(amount) ? Number(amount).toFixed(2) : amount));
  const pay = amounts.length ? [amounts.join(' - '), first(row, 'payfrequencybasis')].filter(Boolean).join(' ') : '';

  // A field's label is the heading of the page line its element sits on. Employer-defined fields have an
  // empty heading there, filled from another value of the same row.
  const $ = loadHtml(html);
  const byElement = new Map([...interfaceValues(html, 'requisitionDescriptionInterface'), ...row.map((field): [string, string] => [field.element, field.value])]);
  const labelOf = (node: ReturnType<typeof $>) => {
    const heading = node.closest('.contentlinepanel').find('.subtitle, .titlepage').first();
    const text = clean(heading.text()) || clean(byElement.get((heading.attr('id') ?? '').split('.').pop() ?? ''));
    return text.replace(/\s*:$/, '');
  };

  const sections: string[] = [];
  const factLists: string[] = [];
  let facts: { label: string; values: string[] }[] = [];
  const flush = () => {
    if (facts.length) factLists.push(`<ul>${facts.map((fact) => `<li>${escapeHtml(fact.label)}: ${escapeHtml(fact.values.join(', '))}</li>`).join('')}</ul>`);
    facts = [];
  };
  const seen = new Set<string>();
  const labelled: [string, string][] = [];
  for (const field of row) {
    const value = field.value.trim();
    if (!value || value === 'true' || value === 'false' || NOT_BODY.test(field.name) || seen.has(field.name)) continue;
    // The same value is also handed to helper entries that are not on the page; only the visible element counts.
    const node = $(`[id="requisitionDescriptionInterface.${field.element}"]`);
    if (!node.length) continue;
    const label = labelOf(node);
    if (value.startsWith('!*!')) { // rich text
      seen.add(field.name);
      flush();
      sections.push((label ? `<h3>${escapeHtml(label)}</h3>\n` : '') + value.slice(3).trim());
      continue;
    }
    if (!label) continue;
    seen.add(field.name);
    let text = clean(value);
    if (PAY_FIELD.test(field.name)) { // low, high and "Hourly" arrive as three values: show them as one
      if (!pay || seen.has('pay')) continue;
      seen.add('pay');
      text = pay;
    }
    labelled.push([label, text]);
    const last = facts.at(-1);
    if (last && last.label === label) last.values.push(text); // "Status: Regular" then "Status: Part-time"
    else facts.push({ label, values: [text] });
  }
  flush();
  if (!sections.length && !factLists.length) structureChanged('taleo-enterprise: posting page has no description');

  // Employers label their own fields; a few labels are common enough to route to the structured fields.
  const under = (pattern: RegExp) => labelled.filter(([label]) => pattern.test(label)).map(([, text]) => text);
  const types = [first(row, 'jobschedule'), first(row, 'jobtype'), first(row, 'employeestatus'), ...under(/^(position type|job type|employment type|employee status|status|schedule)$/i)];
  const deadline = under(/deadline|clos(e|ing) date|apply by/i).map((text) => taleoDate(text)).find(Boolean);
  const site = first(row, 'sitecity') ? [first(row, 'sitecity'), first(row, 'sitesname')].filter(Boolean).join(', ') : '';
  return {
    ...job,
    partial: false,
    title,
    reqId: first(row, 'contestnumber') || job.reqId,
    descriptionHtml: [...sections, ...factLists].join('\n'),
    locationRaw: site || first(row, 'primarylocation') || job.locationRaw,
    typeRaw: [...new Set(types.filter(Boolean))].join(', ') || job.typeRaw,
    salaryRaw: pay || undefined,
    categoryRaw: first(row, 'jobfield') || job.categoryRaw,
    department: first(row, 'organization') || under(/^department$/i)[0] || job.department,
    postedAt: taleoDate(first(row, 'postingdate')) ?? job.postedAt,
    closesAt: taleoDate(first(row, 'unpostingdate')) ?? deadline ?? taleoDate(first(row, 'closedate')) ?? job.closesAt,
  };
}

// What the faceted page's own script sends for "all jobs": every panel's state, all of it empty.
const noSelection = (ids: string[]) => ({ searchFilterSelections: ids.map((id) => ({ id, selectedValues: [] })) });
const facetedBody = (pageNo: number) => ({
  multilineEnabled: false,
  sortingSelection: { sortBySelectionParam: '1', ascendingSortingOrder: 'false' }, // posting date, newest first
  fieldData: { fields: { KEYWORD: '', LOCATION: '' }, valid: true },
  filterSelectionParam: noSelection(['POSTING_DATE', 'LOCATION', 'JOB_FIELD']),
  advancedSearchFiltersSelectionParam: noSelection(['ORGANIZATION', 'LOCATION', 'JOB_FIELD', 'JOB_NUMBER', 'URGENT_JOB', 'EMPLOYEE_STATUS', 'WILL_TRAVEL', 'JOB_SHIFT']),
  pageNo,
});

interface SectionRead { jobs: RawJob[]; note: string }

async function readFaceted(ctx: AdapterContext, origin: string, lang: string, settings: FacetedSettings, detailBase: string): Promise<SectionRead> {
  const api = `${origin}/careersection/rest/jobboard/searchjobs?lang=${lang}&portal=${settings.portal}`;
  const jobs: RawJob[] = [];
  let total = 0;
  for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
    const res = await ctx.http.postJson(api, facetedBody(pageNo), { headers: { tz: 'GMT-05:00', tzname: 'America/Toronto' } });
    const page = parseFacetedList(parseJson(res.text, 'taleo-enterprise search'), settings.headings, detailBase);
    total = page.total;
    jobs.push(...page.jobs);
    if (!page.jobs.length || pageNo * page.pageSize >= total) break;
  }
  // The count can run a little ahead of the rows actually served, but never by much.
  if (total - jobs.length > Math.max(3, total * 0.2)) structureChanged(`taleo-enterprise: search counts ${total} postings but served ${jobs.length}`);
  return { jobs, note: `api totalCount=${total}, ${jobs.length} listed` };
}

async function readClassic(ctx: AdapterContext, sectionUrl: string, firstHtml: string, detailBase: string): Promise<SectionRead> {
  let page = parseClassicList(firstHtml, detailBase);
  let html = firstHtml;
  if (page.total > page.jobs.length) {
    // The page's "Results per page" control: 100 is its largest choice.
    html = (await ctx.http.postForm(`${sectionUrl}/jobsearch.ftl`, {
      ...classicFormFields(firstHtml),
      ftlinterfaceid: 'requisitionListInterface', ftlcompid: 'actNbElementByPage', jsfCmdId: 'actNbElementByPage', ftlcompclass: 'PageComponent',
      'actNbElementByPage.target': '', initialHistoryOld: '', 'rlPager.currentPage': '1', dropListSize: '100',
    })).text;
    page = parseClassicList(html, detailBase);
  }
  const jobs = [...page.jobs];
  for (let pageNo = 2; jobs.length < page.total && pageNo <= MAX_PAGES; pageNo++) {
    const reply = await ctx.http.postForm(`${sectionUrl}/jobsearch.ajax`, {
      ...classicFormFields(html),
      ftlinterfaceid: 'requisitionListInterface', ftlcompid: 'rlPager', jsfCmdId: 'rlPager', ftlcompclass: 'PagerComponent',
      ftlcallback: 'ftlPager_processResponse', ftlajaxid: `ftlx${pageNo - 1}`, 'rlPager.currentPage': String(pageNo), dropListSize: String(page.pageSize),
    });
    const more = parseClassicPagerReply(reply.text, html, detailBase);
    if (!more.length) break;
    jobs.push(...more);
  }
  if (jobs.length < page.total - Math.max(2, page.total * 0.03)) structureChanged(`taleo-enterprise: page counts ${page.total} postings but ${jobs.length} were read`);
  return { jobs, note: `page counts ${page.total}, ${jobs.length} listed` };
}

export const adapter: Adapter = {
  name: 'taleo-enterprise',
  async list(ctx) {
    const host = String(ctx.params.host).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const lang = String(ctx.params.lang ?? 'en');
    const sections: string[] = (Array.isArray(ctx.params.section) ? ctx.params.section : [ctx.params.section]).map(String);
    const jobs = new Map<string, RawJob>();
    const notes: string[] = [];
    for (const section of sections) {
      const sectionUrl = `https://${host}/careersection/${section}`;
      const detailBase = `${sectionUrl}/jobdetail.ftl?lang=${lang}&job=`;
      const res = await ctx.http.get(`${sectionUrl}/jobsearch.ftl?lang=${lang}`);
      const settings = parseFacetedSettings(res.text);
      let read: SectionRead;
      if (settings) read = await readFaceted(ctx, `https://${host}`, lang, { ...settings, portal: String(ctx.params.portal ?? settings.portal) }, detailBase);
      else if (/name="ftlpageid"/.test(res.text) && /requisitionListInterface/.test(res.text)) read = await readClassic(ctx, sectionUrl, res.text, detailBase);
      else read = structureChanged(`taleo-enterprise: ${section} is not a job-search page (${clean(loadHtml(res.text)('title').text()).slice(0, 60) || 'no title'})`);
      const prefix = clean(ctx.params.locationPrefix);
      for (const job of read.jobs) {
        if (jobs.has(job.sourceId)) continue;
        jobs.set(job.sourceId, prefix && job.locationRaw ? { ...job, locationRaw: `${prefix}, ${job.locationRaw}` } : job);
      }
      notes.push(`${section}: ${read.note}`);
    }
    return { jobs: [...jobs.values()], evidence: notes.join('; ') };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
