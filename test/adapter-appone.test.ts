import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/appone.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('appone: results page', () => {
  const { jobs, total } = parseList(fixture('appone-list.html'));
  assert.equal(total, 20);
  assert.equal(jobs.length, 20);
  const job = jobs[0];
  assert.equal(job.sourceId, '7230783');
  assert.equal(job.title, 'Family Therapist - Extensive Needs Services');
  assert.match(job.url, /^https:\/\/www\.appone\.com\/MainInfoReq\.asp\?R_ID=7230783&/);
  assert.equal(job.locationRaw, 'ON, Toronto');
  assert.equal(job.categoryRaw, 'Extensive Needs Service');
  assert.equal(jobs[1].categoryRaw, 'Foundation');
  assert.equal(job.partial, true);
  assert.equal(new Set(jobs.map((j) => j.sourceId)).size, 20);
});

test('appone: posting page', () => {
  const listed = parseList(fixture('appone-list.html')).jobs[0];
  const job = parseDetail(fixture('appone-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.reqId, 'EXT-26-00001');
  assert.equal(job.typeRaw, 'Temporary Full-Time');
  assert.equal(job.salaryRaw, 'Band G ($46.98 - $58.71/hr)');
  assert.equal(job.department, 'Extensive Needs Service');
  assert.equal(job.postedAt, '2026-12-02');
  assert.equal(job.closesAt, '2026-12-16');
  assert.ok(job.descriptionHtml!.length > 3000);
  assert.doesNotMatch(job.descriptionHtml!, /Apply Now|smallheader/);
});

test('appone: unrecognised pages throw, a stated zero does not', () => {
  const none = '<html><body><table><tr><td id="cphBody_tdFoundText"><b>0 positions</b> found matching your criteria.</td></tr></table></body></html>';
  assert.deepEqual(parseList(none), { jobs: [], total: 0 });
  assert.throws(() => parseList('<html><body><form id="form1">Search for Jobs</form></body></html>'), /positions found/);
  assert.throws(() => parseDetail('<html><body>This position is no longer available.</body></html>', { sourceId: '1', url: 'x', title: 'x' }), /Description row/);
});
