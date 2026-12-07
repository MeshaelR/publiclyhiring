import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/silkroad.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const BASE = 'https://jobs-ca.silkroad.com/Baycrest/Careers';

test('silkroad: list page', () => {
  const { jobs, pages } = parseList(fixture('silkroad-list.html'), BASE);
  assert.equal(pages, 4);
  assert.equal(jobs.length, 10);
  const job = jobs[1];
  assert.equal(job.sourceId, '6050');
  assert.equal(job.url, `${BASE}/jobs/6050`);
  assert.equal(job.title, 'Clinical Navigator, Central Navigation');
  assert.equal(job.locationRaw, 'Toronto');
  assert.equal(job.categoryRaw, 'Ambulatory Services');
  assert.equal(job.partial, true);
});

test('silkroad: posting page', () => {
  const listed = parseList(fixture('silkroad-list.html'), BASE).jobs[1];
  const job = parseDetail(fixture('silkroad-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.title, 'Clinical Navigator, Central Navigation');
  assert.equal(job.postedAt, '2026-12-02');
  assert.equal(job.typeRaw, 'PART TIME');
  assert.equal(job.reqId, '10409');
  assert.equal(job.locationRaw, '3560 Bathurst Street, Toronto');
  assert.ok(job.descriptionHtml!.length > 5000);
  assert.doesNotMatch(job.descriptionHtml!, /a2a_kit|<iframe/);
});

test('silkroad: empty result needs the "no results" notice', () => {
  const none = '<html><body><section><h2 id="Jobs_JobSearchResults_NoResults_PageHeading">Can\'t find results that match</h2></section></body></html>';
  assert.deepEqual(parseList(none, BASE), { jobs: [], pages: 1 });
  assert.throws(() => parseList('<html><body><h1>Sign in</h1></body></html>', BASE), /silkroad/);
  assert.throws(() => parseDetail('<html><body><h1>Gone</h1></body></html>', { sourceId: '1', url: 'x', title: 'x' }), /no job description/);
});
