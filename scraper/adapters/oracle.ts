// Oracle Recruiting Cloud ("Candidate Experience") career sites: the public REST resources the site's own
// pages read.
//
// params: { host: "ehtc.fa.ca2.oraclecloud.com", site: "CX_1" }
//
// The list gives title, dates and location; the posting text comes from the detail resource.

import { instantToDate } from '../normalize/dates.ts';
import type { Adapter, RawJob } from '../types.ts';
import { clean, parseJson, structureChanged } from './util.ts';

const PAGE = 100;
const EXPAND = 'requisitionList.workLocation,requisitionList.otherWorkLocations,requisitionList.secondaryLocations,requisitionList.requisitionFlexFields';

export const listUrl = (host: string, site: string, offset: number, limit = PAGE) =>
  `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=${EXPAND}` +
  `&finder=findReqs;siteNumber=${encodeURIComponent(site)},limit=${limit},offset=${offset},sortBy=POSTING_DATES_DESC`;

export const detailUrl = (host: string, site: string, id: string) =>
  `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true` +
  `&finder=ById;Id=%22${encodeURIComponent(id)}%22,siteNumber=${encodeURIComponent(site)}`;

export const publicUrl = (host: string, site: string, id: string) =>
  `https://${host}/hcmUI/CandidateExperience/en/sites/${encodeURIComponent(site)}/job/${encodeURIComponent(id)}`;

const isoDay = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : undefined);
const GENERIC_PLACE = /^(on|ont|ontario|canada|ca)$/i;

/** Town first, so that a street or building name is never mistaken for the municipality. */
function locationText(req: any): string | undefined {
  const parts: string[] = [];
  const towns: string[] = [];
  const add = (text: string) => { if (text && !parts.includes(text)) parts.push(text); };
  for (const loc of [...(Array.isArray(req.workLocation) ? req.workLocation : []), ...(Array.isArray(req.otherWorkLocations) ? req.otherWorkLocations : [])]) {
    const town = clean(loc?.TownOrCity);
    const name = clean(loc?.LocationName) || clean(loc?.AddressLine1);
    if (town) {
      towns.push(town.toLowerCase());
      const where = [town, clean(loc.Region3)].filter(Boolean).join(', ');
      add(name && !name.toLowerCase().includes(town.toLowerCase()) ? `${where} (${name})` : where);
    } else if (name) {
      add(name);
    }
  }
  const named = [clean(req.PrimaryLocation), ...(Array.isArray(req.secondaryLocations) ? req.secondaryLocations.map((loc: any) => clean(loc?.Name)) : [])];
  for (const text of named) {
    if (!text) continue;
    const first = text.split(',')[0].trim();
    // "ON, Canada" adds nothing once a town is known, and neither does the town said twice.
    if (towns.length && (GENERIC_PLACE.test(first) || towns.includes(first.toLowerCase()))) continue;
    add(text);
  }
  return parts.join('; ') || undefined;
}

const flexFields = (req: any): { prompt: string; value: string }[] =>
  (Array.isArray(req.requisitionFlexFields) ? req.requisitionFlexFields : [])
    .map((field: any) => ({ prompt: clean(field?.Prompt), value: clean(field?.Value) }))
    .filter((field: { prompt: string; value: string }) => field.prompt && field.value);

const PAY_PROMPT = /\b(pay|salary|wages?|rate|compensation|salaire)\b/i;
const money = (value: string) => (/^\d[\d,]*(\.\d+)?$/.test(value) ? `$${value}` : value);

/** Employer-defined fields such as "Minimum Pay Range" / "Maximum Pay Range" or "Rate of Pay". */
function salaryText(req: any): string | undefined {
  const pay = flexFields(req).filter((field) => PAY_PROMPT.test(field.prompt) && /\d/.test(field.value));
  if (!pay.length) return undefined;
  const min = pay.find((field) => /\bmin/i.test(field.prompt));
  const max = pay.find((field) => /\bmax/i.test(field.prompt));
  if (min && max) return `${money(min.value)} - ${money(max.value)}`;
  return pay.map((field) => `${field.prompt}: ${money(field.value)}`).join('; ');
}

function typeText(req: any): string | undefined {
  const parts: string[] = [];
  const add = (value: unknown) => { const text = clean(value); if (text && !parts.includes(text)) parts.push(text); };
  add(req.JobSchedule);
  add(req.WorkerType);
  add(req.ContractType);
  add(req.JobType);
  for (const field of flexFields(req)) {
    if (/^(yes|oui)$/i.test(field.value)) { if (/\bcontract position\b/i.test(field.prompt)) add('Contract'); continue; }
    if (/^(no|non)$/i.test(field.value)) continue;
    if (/\b(job|employment|position) (status|type)\b/i.test(field.prompt)) add(field.value);
  }
  add(req.WorkplaceType);
  return parts.join(' | ') || undefined;
}

function departmentText(req: any): string | undefined {
  const flex = flexFields(req).find((field) => /^(division|department|d[ée]partement)$/i.test(field.prompt));
  return clean(req.Department) || flex?.value || clean(req.Organization) || undefined;
}

/** One page of the list resource. `count` is the number of rows on the page, before any are skipped. */
export function parseList(data: any, host: string, site: string): { jobs: RawJob[]; total: number; count: number } {
  const search = data?.items?.[0];
  if (!search || !Array.isArray(search.requisitionList) || typeof search.TotalJobsCount !== 'number') {
    structureChanged('oracle: no items[0].requisitionList or TotalJobsCount');
  }
  const jobs: RawJob[] = [];
  for (const req of search.requisitionList) {
    const id = clean(req?.Id);
    const title = clean(req?.Title);
    if (!id || !title) continue;
    jobs.push({
      sourceId: id,
      url: publicUrl(host, site, id),
      title,
      locationRaw: locationText(req),
      postedAt: isoDay(req.PostedDate),
      closesAt: isoDay(req.PostingEndDate),
      typeRaw: typeText(req),
      salaryRaw: salaryText(req),
      reqId: id,
      categoryRaw: clean(req.JobFamily) || undefined,
      department: departmentText(req),
      partial: true,
    });
  }
  return { jobs, total: search.TotalJobsCount, count: search.requisitionList.length };
}

const section = (heading: string, html: unknown) => (typeof html === 'string' && html.trim() ? `<h2>${heading}</h2>\n${html}` : '');

export function parseDetail(data: any, job: RawJob): RawJob {
  const req = data?.items?.[0];
  if (!req || clean(req.Id) !== job.sourceId || typeof req.ExternalDescriptionStr !== 'string') {
    structureChanged(`oracle: detail for ${job.sourceId} has no matching item with ExternalDescriptionStr`);
  }
  const body = [
    req.ExternalDescriptionStr,
    section('Responsibilities', req.ExternalResponsibilitiesStr),
    section('Qualifications', req.ExternalQualificationsStr),
    section('About us', [req.CorporateDescriptionStr, req.OrganizationDescriptionStr].filter((part) => typeof part === 'string' && part.trim()).join('\n')),
  ].filter((part) => part && part.trim()).join('\n');
  if (!body) structureChanged(`oracle: detail for ${job.sourceId} has no posting text`);
  return {
    ...job,
    partial: false,
    title: clean(req.Title) || job.title,
    descriptionHtml: body,
    locationRaw: locationText(req) ?? job.locationRaw,
    // Posting dates are instants; the end is usually 23:59 Toronto time, i.e. early next morning in UTC.
    postedAt: instantToDate(req.ExternalPostedStartDate) ?? job.postedAt,
    closesAt: instantToDate(req.ExternalPostedEndDate) ?? job.closesAt,
    typeRaw: typeText(req) ?? job.typeRaw,
    salaryRaw: salaryText(req) ?? job.salaryRaw,
    categoryRaw: clean(req.Category) || job.categoryRaw,
    department: departmentText(req) ?? job.department,
  };
}

export const adapter: Adapter = {
  name: 'oracle',
  async list(ctx) {
    const { host, site } = ctx.params;
    if (!host || !site) throw new Error('oracle: params need host and site');
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let total = 0;
    for (let offset = 0, page = 0; page < 60; page++) {
      const res = await ctx.http.get(listUrl(host, site, offset), { headers: { accept: 'application/json' } });
      const parsed = parseList(parseJson(res.text, 'oracle list'), host, site);
      total = parsed.total;
      for (const job of parsed.jobs) {
        if (seen.has(job.sourceId)) continue;
        seen.add(job.sourceId);
        jobs.push(job);
      }
      offset += parsed.count;
      if (!parsed.count || offset >= total) break;
    }
    return { jobs, reportedTotal: total, evidence: `api total=${total}` };
  },
  async detail(ctx, job) {
    const { host, site } = ctx.params;
    const res = await ctx.http.get(detailUrl(host, site, job.sourceId), { headers: { accept: 'application/json' } });
    return parseDetail(parseJson(res.text, 'oracle detail'), job);
  },
};
