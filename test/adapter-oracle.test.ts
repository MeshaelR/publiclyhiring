// Oracle Recruiting Cloud parsers against saved responses (CAMH and Metrolinx, 2026-12-07).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detailUrl, listUrl, parseDetail, parseList } from '../scraper/adapters/oracle.ts';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8'));
const HOST = 'iaemup.fa.ocs.oraclecloud.com';

test('oracle: list page', () => {
  const page = parseList(fixture('oracle-list.json'), HOST, 'CX_1');
  assert.equal(page.total, 52);
  assert.equal(page.count, 6);
  assert.equal(page.jobs.length, 6);
  const job = page.jobs[0];
  assert.equal(job.sourceId, '1877');
  assert.equal(job.reqId, '1877');
  assert.equal(job.title, 'Service Coordinator - COMPASS');
  assert.equal(job.url, 'https://iaemup.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/1877');
  assert.equal(job.locationRaw, 'Toronto, ON (100 Stokes Street)');
  assert.equal(job.postedAt, '2026-12-07');
  assert.equal(job.closesAt, undefined);
  assert.equal(job.partial, true);
  // A remote posting keeps its work arrangement and the wider primary location.
  const remote = page.jobs.find((entry) => entry.sourceId === '2222')!;
  assert.match(remote.typeRaw!, /Remote/);
  assert.match(remote.locationRaw!, /^Toronto, ON/);
});

test('oracle: detail', () => {
  const [job] = parseList(fixture('oracle-list.json'), HOST, 'CX_1').jobs;
  const full = parseDetail(fixture('oracle-detail.json'), job);
  assert.equal(full.partial, false);
  assert.equal(full.closesAt, '2026-12-14');
  assert.equal(full.postedAt, '2026-12-07');
  assert.equal(full.categoryRaw, 'Clinical (Allied Health)');
  assert.equal(full.department, '1.1ADD - COMPASS');
  assert.equal(full.typeRaw, 'Full Time Contract No Benefits | On-site');
  assert.equal(full.locationRaw, 'Toronto, ON (100 Stokes Street)');
  assert.match(full.descriptionHtml!, /^<p><span>Concurrent Outpatient Medical/);
  assert.match(full.descriptionHtml!, /<h2>Responsibilities<\/h2>/);
  assert.match(full.descriptionHtml!, /<h2>Qualifications<\/h2>/);
  assert.match(full.descriptionHtml!, /<h2>About us<\/h2>/);
  assert.doesNotMatch(full.descriptionHtml!, /undefined|null/);
});

test('oracle: pay range, division and building-only location from employer-defined fields', () => {
  const stub = { sourceId: '117925', url: 'https://ehtc.fa.ca2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/117925', title: 'Bus Control Officer', partial: true };
  const full = parseDetail(fixture('oracle-detail-payrange.json'), stub);
  assert.equal(full.salaryRaw, '$72,445.00 - $100,063.00');
  assert.equal(full.department, 'Operations');
  assert.equal(full.typeRaw, 'Full Time');
  assert.equal(full.locationRaw, 'Oshawa Garage; Canada');
  // 2026-12-11T04:59Z is the evening of 10 December in Toronto.
  assert.equal(full.closesAt, '2026-12-10');
  assert.equal(full.postedAt, '2026-12-01');
});

test('oracle: empty site and unrecognised responses', () => {
  const empty = parseList({ items: [{ TotalJobsCount: 0, requisitionList: [] }], count: 1 }, HOST, 'CX_1');
  assert.deepEqual(empty, { jobs: [], total: 0, count: 0 });
  assert.throws(() => parseList({ items: [] }, HOST, 'CX_1'), /requisitionList/);
  assert.throws(() => parseList({ items: [{ requisitionList: [] }] }, HOST, 'CX_1'), /TotalJobsCount/);
  const stub = { sourceId: '999', url: 'https://example.org/', title: 'x' };
  assert.throws(() => parseDetail({ items: [] }, stub), /no matching item/);
  // A detail for some other requisition must not be attached to this posting.
  assert.throws(() => parseDetail(fixture('oracle-detail.json'), stub), /no matching item/);
});

test('oracle: request URLs', () => {
  assert.equal(
    listUrl('h.example', 'CX_1', 100),
    'https://h.example/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.workLocation,requisitionList.otherWorkLocations,requisitionList.secondaryLocations,requisitionList.requisitionFlexFields&finder=findReqs;siteNumber=CX_1,limit=100,offset=100,sortBy=POSTING_DATES_DESC',
  );
  assert.equal(
    detailUrl('h.example', 'CX_1', '117925'),
    'https://h.example/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22117925%22,siteNumber=CX_1',
  );
});
