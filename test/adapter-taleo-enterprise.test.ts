// Taleo Enterprise parsers against saved responses from hhsc.taleo.net (classic search), aa165.taleo.net and
// humber.taleo.net (faceted search).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  classicFormFields, parseClassicList, parseClassicPagerReply, parseDetail, parseFacetedList, parseFacetedSettings, taleoDate,
} from '../scraper/adapters/taleo-enterprise.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const DETAIL = 'https://hhsc.taleo.net/careersection/2/jobdetail.ftl?lang=en&job=';

test('taleo-enterprise: classic search page', () => {
  const html = fixture('taleo-enterprise-classic-list.html');
  const page = parseClassicList(html, DETAIL);
  assert.equal(page.total, 38);
  assert.equal(page.pageSize, 10);
  assert.equal(page.page, 1);
  assert.equal(page.jobs.length, 10);
  assert.deepEqual(page.jobs[0], {
    sourceId: '128184',
    reqId: '128184',
    url: 'https://hhsc.taleo.net/careersection/2/jobdetail.ftl?lang=en&job=128184',
    title: 'Clerk 1',
    locationRaw: 'Ontario-Hamilton',
    typeRaw: 'Part-time',
    department: 'SURG OP MUMC',
    categoryRaw: undefined,
    postedAt: '2026-12-03',
    closesAt: '2026-12-10',
    partial: true,
  });
  // Escaped punctuation in values is restored.
  assert.ok(page.jobs.some((job) => job.department === 'CC, Seniors, Palliative & MSK'));

  const fields = classicFormFields(html);
  assert.equal(fields.ftlpageid, 'reqListBasicPage');
  assert.equal(fields['listRequisition.nbElements'], '38');
  assert.ok(fields.csrftoken);
  assert.ok('dropListSize' in fields && 'keyword' in fields);
  assert.equal(fields.initialHistory, undefined);

  assert.equal(parseFacetedSettings(html), null);
  assert.throws(() => parseClassicList('<html><head><title>Career Section Unavailable</title></head></html>', DETAIL), /not a classic job-search page/);
  assert.throws(() => parseClassicList(html.replace("api.fillList('requisitionListInterface'", "api.other('x'"), DETAIL), /does not fill listRequisition/);
});

test('taleo-enterprise: classic pager reply', () => {
  const jobs = parseClassicPagerReply(fixture('taleo-enterprise-classic-pager.html'), fixture('taleo-enterprise-classic-list.html'), DETAIL);
  assert.equal(jobs.length, 13);
  assert.equal(jobs[0].sourceId, '128092');
  assert.equal(jobs[0].title, 'Reg Arrhythmia Technologist');
  assert.equal(jobs[0].department, 'CARDIOVASCULAR GEN');
  assert.equal(jobs[0].closesAt, '2026-12-09');
  assert.ok(jobs.every((job) => /^\d+$/.test(job.sourceId) && job.postedAt && job.title));
  assert.throws(() => parseClassicPagerReply('<html>Session expired</html>', fixture('taleo-enterprise-classic-list.html'), DETAIL), /pager reply not recognised/);
});

test('taleo-enterprise: faceted search page and results', () => {
  const settings = parseFacetedSettings(fixture('taleo-enterprise-faceted-page.html'))!;
  assert.deepEqual(settings, { portal: '8216760849', headings: ['Requisition Title', 'Location', 'Posting Date'] });

  const base = 'https://humber.taleo.net/careersection/hbr_ex/jobdetail.ftl?lang=en&job=';
  const page = parseFacetedList(JSON.parse(fixture('taleo-enterprise-faceted-list.json')), settings.headings, base);
  assert.equal(page.total, 14); // the count runs ahead of the rows served
  assert.equal(page.pageSize, 25);
  assert.equal(page.jobs.length, 12);
  assert.deepEqual(page.jobs[1], {
    sourceId: '37548',
    reqId: '37548',
    url: 'https://humber.taleo.net/careersection/hbr_ex/jobdetail.ftl?lang=en&job=37548',
    title: 'Manager, Transition and Engagement - UGH - FT Admin Temp',
    locationRaw: 'University of Guelph-Humber',
    typeRaw: undefined,
    categoryRaw: undefined,
    department: undefined,
    postedAt: '2026-12-04',
    closesAt: undefined,
    partial: true,
  });
  assert.equal(page.jobs[0].title, 'Assistant, Night Operations - Campus Services - RPT');
  assert.equal(page.jobs[0].locationRaw, 'Multiple Locations');

  assert.deepEqual(parseFacetedList({ requisitionList: [], pagingData: { currentPageNo: 1, pageSize: 25, totalCount: 0 } }, settings.headings, base), { jobs: [], total: 0, pageSize: 25 });
  assert.throws(() => parseFacetedList({ error: 'x' }, settings.headings, base), /no requisitionList/);
});

test('taleo-enterprise: posting page', () => {
  const listed = { sourceId: '128184', url: DETAIL + '128184', title: 'From the list', partial: true };
  const job = parseDetail(fixture('taleo-enterprise-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.title, 'Clerk 1');
  assert.equal(job.reqId, '128184');
  assert.equal(job.locationRaw, 'Ontario-Hamilton');
  assert.equal(job.typeRaw, 'Part-time, Regular');
  assert.equal(job.salaryRaw, '$29.23 - $29.83 Hourly'); // the page gives 29.2343 and 29.8313
  assert.equal(job.categoryRaw, 'Administrative/Service');
  assert.equal(job.department, 'SURG OP MUMC');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.closesAt, '2026-12-10');
  const html = job.descriptionHtml!;
  // Text sections come first, the labelled facts after them.
  assert.match(html, /^<h3>Position Summary<\/h3>/);
  assert.match(html, /<\/P>\s*<ul><li>Job: Administrative\/Service<\/li><li>Primary Location: Ontario-Hamilton<\/li>/i);
  assert.match(html, /<li>Status: Regular, Part-time<\/li>/);
  assert.match(html, /<li>Salary: \$29\.23 - \$29\.83 Hourly<\/li>/);
  assert.match(html, /<h3>Position Summary<\/h3>\s*<P[^>]*>.*Unit Summary/);
  assert.match(html, /<h3>Qualifications<\/h3>/);
  assert.doesNotMatch(html, /Apply Online|Add to My Job Cart|!\*!|%3C/);

  assert.throws(() => parseDetail(fixture('taleo-enterprise-classic-list.html'), listed), /not a posting page \(reqListBasicPage\)/);
  assert.throws(() => parseDetail('<html><head><title>Career Section Unavailable</title></head></html>', listed), /not a posting page \(Career Section Unavailable\)/);
});

test('taleo-enterprise: posting page with employer-defined fields', () => {
  const job = parseDetail(fixture('taleo-enterprise-detail-custom-fields.html'), { sourceId: '37548', url: 'u', title: 't', locationRaw: 'From the list' });
  assert.equal(job.title, 'Manager, Transition and Engagement - UGH - FT Admin Temp');
  assert.equal(job.locationRaw, 'Etobicoke, University of Guelph-Humber'); // city first
  assert.equal(job.typeRaw, 'PT Administration');
  assert.equal(job.categoryRaw, 'Student Affairs and Services');
  assert.equal(job.department, 'University of Guelph-Humber');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.closesAt, '2026-12-21'); // "Deadline to Apply: December 21, 2026"
  assert.match(job.descriptionHtml!, /^<h3>Description<\/h3>/);
  assert.match(job.descriptionHtml!, /<li>Hours Per Week: 37\.5<\/li><li>Position Type: PT Administration<\/li>/);
  assert.match(job.descriptionHtml!, /<li>Deadline to Apply: December 21, 2026<\/li>/);
});

test('taleo-enterprise: dates', () => {
  assert.equal(taleoDate('Dec 4, 2026, 12:00:00 AM'), '2026-12-04');
  assert.equal(taleoDate('December 21, 2026'), '2026-12-21');
  assert.equal(taleoDate('12/4/26'), '2026-12-04');
  assert.equal(taleoDate('11/30/2026'), '2026-11-30');
  assert.equal(taleoDate('Ongoing'), undefined);
  assert.equal(taleoDate('30/11/26'), undefined);
  assert.equal(taleoDate(undefined), undefined);
});

test('taleo-enterprise: list() over a faceted section, with a location prefix', async () => {
  const { adapter } = await import('../scraper/adapters/taleo-enterprise.ts');
  const calls: string[] = [];
  const reply = (text: string) => ({ status: 200, url: '', text, headers: new Headers(), json: () => JSON.parse(text) });
  const http = {
    get: async (url: string) => { calls.push(`GET ${url}`); return reply(fixture('taleo-enterprise-faceted-page.html')); },
    postJson: async (url: string, body: any) => { calls.push(`POST ${url} page ${body.pageNo}`); return reply(fixture('taleo-enterprise-faceted-list.json')); },
  };
  const ctx: any = { http, params: { host: 'humber.taleo.net', section: 'hbr_ex', locationPrefix: 'Toronto' }, known: () => false, log: () => {} };
  const result = await adapter.list(ctx);
  assert.deepEqual(calls, [
    'GET https://humber.taleo.net/careersection/hbr_ex/jobsearch.ftl?lang=en',
    'POST https://humber.taleo.net/careersection/rest/jobboard/searchjobs?lang=en&portal=8216760849 page 1',
  ]);
  assert.equal(result.jobs.length, 12);
  assert.equal(result.reportedTotal, undefined);
  assert.equal(result.evidence, 'hbr_ex: api totalCount=14, 12 listed');
  assert.equal(result.jobs[1].locationRaw, 'Toronto, University of Guelph-Humber');
  assert.equal(result.jobs[1].url, 'https://humber.taleo.net/careersection/hbr_ex/jobdetail.ftl?lang=en&job=37548');
});
