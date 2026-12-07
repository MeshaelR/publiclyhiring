import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList, parsePage } from '../scraper/adapters/uhn.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const BASE = 'https://forms.uhn.ca/UHNCareers';

test('uhn: careers page points at the list', () => {
  assert.deepEqual(parsePage(fixture('uhn-page.html'), BASE), { listUrl: 'https://forms.uhn.ca/UHNCareers/Home/GetAll?tcnt=141', total: 141 });
  assert.throws(() => parsePage('<html><body><h1>Service unavailable</h1></body></html>', BASE), /job grid/);
});

test('uhn: list', () => {
  const data = JSON.parse(fixture('uhn-list.json'));
  const jobs = parseList(data, BASE);
  assert.equal(jobs.length, 24);
  const job = jobs[0];
  assert.equal(job.sourceId, '744000165775354');
  assert.equal(job.url, `${BASE}/Home/Posting/744000165775354`);
  assert.equal(job.title, 'Anesthesia Assistant');
  assert.equal(job.locationRaw, 'Toronto General Hospital');
  assert.equal(job.typeRaw, 'Permanent Full Time');
  assert.equal(job.department, 'Surgical Program');
  assert.equal(job.reqId, 'REF14162E');
  assert.equal(job.categoryRaw, undefined);
  assert.equal(job.partial, true);
  // Postings for partner organisations can be left out by brand.
  const own = parseList(data, BASE, ['Partner Organization']);
  assert.ok(own.length < jobs.length && own.length >= 20);
  assert.ok(own.every((j) => !/partner organization/i.test(j.categoryRaw ?? '')));
  assert.deepEqual(parseList({ data: [] }, BASE), []);
  assert.throws(() => parseList({ error: 'x' }, BASE), /data array/);
});

test('uhn: posting page (SmartRecruiters)', () => {
  const listed = parseList(JSON.parse(fixture('uhn-list.json')), BASE)[0];
  const job = parseDetail(fixture('uhn-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.postedAt, '2026-12-07');
  assert.equal(job.closesAt, '2026-12-31');
  assert.equal(job.salaryRaw, '$47.90 to $59.87 per hour');
  assert.equal(job.locationRaw, 'Toronto General Hospital, Toronto');
  assert.match(job.descriptionHtml!, /^<h3>Job Description<\/h3>/);
  assert.match(job.descriptionHtml!, /<h3>Qualifications<\/h3>/);
  assert.doesNotMatch(job.descriptionHtml!, /Company Description/);
  assert.throws(() => parseDetail('<html><body><h1>Sorry, this job has expired</h1></body></html>', listed), /job sections/);
});
