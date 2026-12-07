import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/phenom.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const BASE = 'https://careers.omers.com/ca/en';

test('phenom: search-results page', () => {
  const { jobs, read, total } = parseList(fixture('phenom-search.html'), BASE);
  assert.equal(total, 44);
  assert.equal(read, 10);
  assert.equal(jobs.length, 10);
  const job = jobs[0];
  assert.equal(job.sourceId, 'JR-7942');
  assert.equal(job.url, `${BASE}/job/JR-7942/Associate-Director-Legal-Services-Construction`);
  assert.equal(job.title, 'Associate Director, Legal Services - Construction');
  assert.equal(job.locationRaw, 'Toronto, Ontario, Canada');
  assert.equal(job.typeRaw, 'Full time');
  assert.equal(job.categoryRaw, 'Risk, Legal & Compliance Management');
  assert.equal(job.postedAt, '2026-09-30');
  assert.equal(job.partial, true);
  // A site shared by two brands can be narrowed to one.
  const own = parseList(fixture('phenom-search.html'), BASE, { omersOrOxford: ['OMERS'] });
  assert.equal(own.read, 10);
  assert.equal(own.jobs.length, 4);
  assert.ok(own.jobs.every((j) => j.sourceId !== 'JR-7942'));
});

test('phenom: posting page', () => {
  const listed = parseList(fixture('phenom-search.html'), BASE).jobs[0];
  const job = parseDetail(fixture('phenom-job.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.salaryRaw, '$122,000.00 - $188,000.00');
  assert.equal(job.department, 'Oxford Properties');
  assert.equal(job.postedAt, '2026-09-30');
  assert.ok(job.descriptionHtml!.length > 5000);
  assert.match(job.descriptionHtml!, /^<p>/);
});

test('phenom: unrecognised pages throw', () => {
  assert.throws(() => parseList('<html><body><h1>Access denied</h1></body></html>', BASE), /phApp\.ddo/);
  assert.throws(() => parseList('<script>phApp.ddo = {"siteConfig":{}}; phApp.x = 1;</script>', BASE), /totalHits/);
  assert.throws(() => parseDetail('<script>phApp.ddo = {"jobDetail":{"data":{}}}; phApp.x = 1;</script>', { sourceId: '1', url: 'x', title: 'x' }), /job description/);
});
