import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseConfig, parseDetail, parseList } from '../scraper/adapters/talentpoolbuilder.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const ORIGIN = 'https://cityofwaterloo.talentpoolbuilder.com';

test('talentpoolbuilder: career page config', () => {
  const config = parseConfig(fixture('talentpoolbuilder-page.html'));
  assert.deepEqual(config, { cp_id: '328', brands: '2395, 2417', type: 'Public', timezone: 'America/Chicago', siteId: '' });
  assert.throws(() => parseConfig('<html><body>Maintenance</body></html>'), /json-data/);
});

test('talentpoolbuilder: list', () => {
  const jobs = parseList(JSON.parse(fixture('talentpoolbuilder-list.json')), ORIGIN);
  assert.equal(jobs.length, 6);
  const job = jobs[0];
  assert.equal(job.sourceId, '301523');
  assert.equal(job.title, 'Program Leader');
  assert.equal(job.url, `${ORIGIN}/Program%2520Leader/301523/?l=en-ca`);
  assert.equal(job.locationRaw, 'Waterloo, ON, Canada');
  assert.equal(job.typeRaw, 'Part-Time Casual (Temporary), onsite');
  assert.equal(job.salaryRaw, '$22.97 Hourly');
  assert.equal(job.reqId, '29012');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.closesAt, '2026-12-13');
  assert.equal(job.partial, true);
  assert.deepEqual(parseList({ result: true, jobs: false }, ORIGIN), []);
  assert.throws(() => parseList({ error: 'nope' }, ORIGIN), /result: true/);
});

test('talentpoolbuilder: posting page', () => {
  const listed = parseList(JSON.parse(fixture('talentpoolbuilder-list.json')), ORIGIN)[0];
  const job = parseDetail(fixture('talentpoolbuilder-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.match(job.descriptionHtml!, /Competition Number/);
  assert.ok(job.descriptionHtml!.length > 3000);
  assert.throws(() => parseDetail('<html><body><h1>Not Found</h1></body></html>', listed), /no job description/);
});
