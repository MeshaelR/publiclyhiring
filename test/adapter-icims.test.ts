// iCIMS parsers against saved pages (Mackenzie Health and Region of Peel, 2026-12-07).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { detailUrl, listUrl, parseDetail, parseList } from '../scraper/adapters/icims.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const MH = 'https://employment-mackenziehealth.icims.com';

test('icims: search results page', () => {
  const page = parseList(fixture('icims-list.html'), MH);
  assert.equal(page.empty, false);
  assert.equal(page.page, 1);
  assert.equal(page.pages, 5);
  assert.equal(page.jobs.length, 4);
  const job = page.jobs[0];
  assert.equal(job.sourceId, '19757');
  assert.equal(job.title, 'Registered Practical Nurse - CVH 7 Medicine DEF (Nephrology)');
  assert.equal(job.url, 'https://employment-mackenziehealth.icims.com/jobs/19757/registered-practical-nurse---cvh-7-medicine-def-%28nephrology%29/job');
  assert.equal(job.reqId, '2026-19757');
  assert.equal(job.locationRaw, 'Vaughan, ON');
  assert.equal(job.typeRaw, 'Temporary Full-Time');
  assert.equal(job.department, 'CVH 7 Medicine DEF (Nephrology)');
  assert.equal(job.partial, true);
  assert.match(job.descriptionHtml!, /^<p>Through a patient and family centered approach/);
  assert.equal(page.jobs[3].typeRaw, 'Permanent Full-Time');
});

test('icims: cards with posted date, closing date and a hybrid flag', () => {
  const page = parseList(fixture('icims-list-dates.html'), 'https://careers-peelregion.icims.com');
  assert.equal(page.pages, 1);
  assert.equal(page.jobs.length, 5);
  const job = page.jobs[0];
  assert.equal(job.sourceId, '18506');
  assert.equal(job.title, 'Housing Support Worker');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.closesAt, '2026-12-11');
  assert.equal(job.typeRaw, 'Hybrid');
  assert.equal(job.reqId, '2026-18506');
  assert.equal(page.jobs[2].title, 'Co-op Student – Construction Inspection');
  assert.equal(page.jobs[2].typeRaw, undefined);
});

test('icims: posting page', () => {
  const [job] = parseList(fixture('icims-list.html'), MH).jobs;
  const full = parseDetail(fixture('icims-detail.html'), job);
  assert.equal(full.partial, false);
  assert.equal(full.sourceId, '19757');
  assert.equal(full.title, job.title);
  assert.equal(full.salaryRaw, '$37.11 - $39.90/Hr.');
  assert.equal(full.typeRaw, 'Temporary Full-Time');
  assert.equal(full.locationRaw, 'Vaughan, ON');
  // The structured data on this page carries placeholder dates; neither may be passed on.
  assert.equal(full.postedAt, undefined);
  assert.equal(full.closesAt, undefined);
  assert.ok(full.descriptionHtml!.length > 5000);
  assert.match(full.descriptionHtml!, /^<h2>Job Description<\/h2>/);
  assert.doesNotMatch(full.descriptionHtml!, /iCIMS_|Apply for this job|<script/i);
});

test('icims: empty result and unrecognised pages', () => {
  assert.deepEqual(parseList(fixture('icims-empty.html'), MH), { jobs: [], page: 1, pages: 1, empty: true });
  assert.throws(() => parseList('<!doctype html><html><body><h1>Sign in</h1></body></html>', MH), /no posting cards/);
  assert.throws(() => parseList('<ul><li class="iCIMS_JobCardItem"><a href="/jobs/1/x/job"><h3>X</h3></a></li></ul>', MH), /Page x of y/);
  const stub = { sourceId: '1', url: `${MH}/jobs/1/x/job`, title: 'x' };
  assert.throws(() => parseDetail('<!doctype html><html><body>Gone</body></html>', stub), /iCIMS_JobContent/);
  assert.throws(() => parseDetail('<div class="iCIMS_JobContent"><h1 class="iCIMS_Header">X</h1></div>', stub), /no description sections/);
});

test('icims: request URLs', () => {
  assert.equal(listUrl('careers-x.icims.com', 0), 'https://careers-x.icims.com/jobs/search?ss=1&pr=0&in_iframe=1');
  assert.equal(detailUrl({ sourceId: '1', url: `${MH}/jobs/1/x/job`, title: 'x' }), `${MH}/jobs/1/x/job?in_iframe=1`);
});
