import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList, parsePage } from '../scraper/adapters/applicantpro.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('applicantpro: careers page component data', () => {
  const { domainId, getParams } = parsePage(fixture('applicantpro-page.html'));
  assert.equal(domainId, '12725');
  assert.equal(JSON.parse(getParams).isInternal, 0);
  assert.throws(() => parsePage('<html><body><h1>Sign in</h1></body></html>'), /JobListings/);
});

test('applicantpro: list', () => {
  const { jobs, total } = parseList(JSON.parse(fixture('applicantpro-list.json')));
  assert.equal(total, 1);
  assert.equal(jobs.length, 1);
  const job = jobs[0];
  assert.equal(job.sourceId, '4289779');
  assert.equal(job.url, 'https://enwin.applicantpro.com/jobs/4289779');
  assert.equal(job.title, 'Board of Directors - ENWIN Ltd.');
  assert.equal(job.locationRaw, 'Windsor, ON');
  assert.equal(job.department, 'CEO Office');
  assert.equal(job.typeRaw, undefined); // "Other" says nothing
  assert.equal(job.postedAt, '2026-11-30');
  assert.equal(job.closesAt, '2026-12-14');
  assert.equal(job.partial, true);
  assert.deepEqual(parseList({ success: true, data: { jobs: [], jobCount: 0 } }), { jobs: [], total: 0 });
  assert.throws(() => parseList({ success: false, message: 'nope' }), /success: true/);
});

test('applicantpro: posting page', () => {
  const listed = parseList(JSON.parse(fixture('applicantpro-list.json'))).jobs[0];
  const job = parseDetail(fixture('applicantpro-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.match(job.descriptionHtml!, /Board of Directors/);
  assert.ok(job.descriptionHtml!.length > 3000);
  assert.throws(() => parseDetail('<html><body><h1>This job is no longer available</h1></body></html>', listed), /JobPosting description/);
});
