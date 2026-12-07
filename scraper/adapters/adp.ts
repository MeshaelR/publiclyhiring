// ADP Workforce Now career centres: the public JSON the career-centre page itself reads.
//
// params: { cid: "04bf51f8-…", ccId: "19000101_000001" | ["9200755402853_2", "19000101_000001"],
//           lang?: "en_CA" | ["fr_CA", "en_CA"] }
//
// `cid` identifies the employer, `ccId` one of its career centres. An employer with several centres lists them
// all; a requisition that shows in more than one centre is kept once.
// A posting is only returned for the language it was written in (en_CA by default; en_US and fr_CA give other
// postings, not translations), so a French-language employer needs lang "fr_CA". With several languages the
// first one listed wins when a posting exists in more than one.
// An unknown ccId answers like an empty career centre (total 0); an unknown cid is a 404.

import type { Adapter, RawJob } from '../types.ts';
import { clean, parseJson, structureChanged } from './util.ts';

const API = 'https://workforcenow.adp.com/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions';
const PUBLIC = 'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html';
const PAGE = 50;

export interface AdpSite { cid: string; ccId: string; lang: string }

const query = (site: AdpSite) => `cid=${encodeURIComponent(site.cid)}&ccId=${encodeURIComponent(site.ccId)}&lang=${site.lang}&locale=${site.lang}`;

/** Value of one named entry in a requisition's customFieldGroup. */
function custom(req: any, group: 'stringFields' | 'dateFields' | 'codeFields', name: string): string {
  const fields = req?.customFieldGroup?.[group];
  if (!Array.isArray(fields)) return '';
  const field = fields.find((entry: any) => entry?.nameCode?.codeValue === name);
  if (!field) return '';
  return clean(group === 'stringFields' ? field.stringValue : group === 'dateFields' ? field.dateValue : field.shortName);
}

/** "83093.00 to 104793.00 (CAD) Annually" → "$83093.00 to $104793.00 (CAD) Annually" so it reads as money. */
function salaryText(req: any): string | undefined {
  const text = custom(req, 'stringFields', 'SalaryRange');
  if (!/\d/.test(text) || text === 'null') return undefined;
  return text.replace(/(^|[^\d.,$])(\d[\d,]*(?:\.\d+)?)/g, '$1$$$2');
}

function locationText(req: any): string | undefined {
  const places: string[] = [];
  for (const entry of Array.isArray(req?.requisitionLocations) ? req.requisitionLocations : []) {
    const named = clean(entry?.nameCode?.shortName);
    const city = clean(entry?.address?.cityName);
    const province = clean(entry?.address?.countrySubdivisionLevel1?.codeValue);
    const text = named || [city, province].filter(Boolean).join(', ');
    if (text && !places.includes(text)) places.push(text);
  }
  return places.join('; ') || undefined;
}

function toJob(req: any, site: AdpSite): RawJob | null {
  const itemId = clean(req?.itemID);
  const title = clean(req?.requisitionTitle);
  if (!itemId || !title) return null;
  // The number the public page uses as jobId; the detail endpoint accepts it as well as the itemID.
  const jobId = custom(req, 'stringFields', 'ExternalJobID');
  // Dates are the career centre's local time with a misleading "Z"; only the day is used.
  const posted = custom(req, 'dateFields', 'PostingDate') || clean(req.postDate);
  const level = clean(req?.workLevelCode?.shortName);
  return {
    sourceId: jobId || itemId,
    url: `${PUBLIC}?cid=${encodeURIComponent(site.cid)}&ccId=${encodeURIComponent(site.ccId)}${jobId ? `&jobId=${encodeURIComponent(jobId)}` : ''}&lang=${site.lang}`,
    title,
    locationRaw: locationText(req),
    postedAt: /^\d{4}-\d{2}-\d{2}/.test(posted) ? posted.slice(0, 10) : undefined,
    // "Other (internship, Co-op, Seasonal)" is ADP's catch-all bucket, not a statement about the job.
    typeRaw: level && !/^other\b/i.test(level) ? level : undefined,
    salaryRaw: salaryText(req),
    reqId: clean(req.clientRequisitionID) || undefined,
    partial: true,
  };
}

/** One page of a career centre's list. `count` is the number of entries on the page, before any are skipped. */
export function parseList(data: any, site: AdpSite): { jobs: RawJob[]; total: number; count: number } {
  if (!data || !Array.isArray(data.jobRequisitions) || typeof data.meta?.totalNumber !== 'number') {
    structureChanged('adp: no jobRequisitions array or meta.totalNumber');
  }
  const jobs: RawJob[] = [];
  for (const req of data.jobRequisitions) {
    const job = toJob(req, site);
    if (job) jobs.push(job);
  }
  return { jobs, total: data.meta.totalNumber, count: data.jobRequisitions.length };
}

export function parseDetail(data: any, job: RawJob): RawJob {
  if (!data || typeof data.requisitionDescription !== 'string' || !data.itemID) structureChanged('adp: no requisitionDescription in detail');
  const level = clean(data.workLevelCode?.shortName);
  return {
    ...job,
    partial: false,
    title: clean(data.requisitionTitle) || job.title,
    descriptionHtml: data.requisitionDescription,
    locationRaw: locationText(data) ?? job.locationRaw,
    typeRaw: level && !/^other\b/i.test(level) ? level : job.typeRaw,
    salaryRaw: salaryText(data) ?? job.salaryRaw,
  };
}

const listOf = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).map((entry) => clean(entry)).filter(Boolean);

export function sitesFrom(params: Record<string, any>): AdpSite[] {
  const ccIds = listOf(params.ccId);
  const langs = listOf(params.lang ?? 'en_CA');
  if (!params.cid || !ccIds.length || !langs.length) throw new Error('adp: params need cid and ccId');
  if (langs.some((lang) => !/^[a-z]{2}_[A-Z]{2}$/.test(lang))) throw new Error('adp: lang must look like en_CA');
  return langs.flatMap((lang) => ccIds.map((ccId) => ({ cid: String(params.cid), ccId, lang })));
}

export const adapter: Adapter = {
  name: 'adp',
  async list(ctx) {
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    const totals: number[] = [];
    let repeats = 0;
    for (const site of sitesFrom(ctx.params)) {
      let total = 0;
      // $skip is the 1-based position of the first entry wanted, not a count of entries to skip.
      for (let start = 1, page = 0; page < 80; page++) {
        const res = await ctx.http.get(`${API}?${query(site)}&$top=${PAGE}&$skip=${start}`, { headers: { accept: 'application/json' } });
        const parsed = parseList(parseJson(res.text, 'adp list'), site);
        total = parsed.total;
        for (const job of parsed.jobs) {
          if (seen.has(job.sourceId)) { repeats++; continue; }
          seen.add(job.sourceId);
          jobs.push(job);
        }
        start += parsed.count;
        if (!parsed.count || start > total) break;
      }
      totals.push(total);
    }
    const sum = totals.reduce((a, b) => a + b, 0);
    return {
      jobs,
      reportedTotal: sum - repeats,
      evidence: `api total=${totals.join('+')}${repeats ? `, ${repeats} listed more than once` : ''}`,
    };
  },
  async detail(ctx, job) {
    const url = new URL(job.url);
    const site: AdpSite = { cid: url.searchParams.get('cid') ?? '', ccId: url.searchParams.get('ccId') ?? '', lang: url.searchParams.get('lang') ?? 'en_CA' };
    const res = await ctx.http.get(`${API}/${encodeURIComponent(job.sourceId)}?${query(site)}`, { headers: { accept: 'application/json' } });
    return parseDetail(parseJson(res.text, 'adp detail'), job);
  },
};
