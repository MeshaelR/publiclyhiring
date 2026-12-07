// ADP Workforce Now parsers against saved responses (City of Markham, 2026-12-07).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList, sitesFrom } from '../scraper/adapters/adp.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const site = { cid: '04bf51f8-d2dd-4641-ba92-183522f6e8b3', ccId: '19000101_000001', lang: 'en_CA' };

test('adp: list page', () => {
  const page = parseList(JSON.parse(fixture('adp-list.json')), site);
  assert.equal(page.total, 16);
  assert.equal(page.count, 5);
  assert.equal(page.jobs.length, 5);
  const job = page.jobs[0];
  assert.equal(job.sourceId, '600662');
  assert.equal(job.title, 'Camp Supervisor - Markham Museum');
  assert.equal(job.url, 'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=04bf51f8-d2dd-4641-ba92-183522f6e8b3&ccId=19000101_000001&jobId=600662&lang=en_CA');
  assert.equal(job.locationRaw, 'Markham, ON, CA');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.reqId, '4951');
  assert.equal(job.salaryRaw, 'Up to $22.95 (CAD) Hourly');
  assert.equal(job.partial, true);
  assert.equal(job.descriptionHtml, undefined);
  assert.equal(page.jobs[3].salaryRaw, '$83093.00 to $104793.00 (CAD) Annually');
});

test('adp: detail', () => {
  const [job] = parseList(JSON.parse(fixture('adp-list.json')), site).jobs;
  const full = parseDetail(JSON.parse(fixture('adp-detail.json')), job);
  assert.equal(full.partial, false);
  assert.equal(full.sourceId, '600662');
  assert.equal(full.title, 'Camp Supervisor - Markham Museum');
  assert.match(full.descriptionHtml!, /City of Markham/);
  assert.ok(full.descriptionHtml!.length > 5000);
});

test('adp: empty career centre and unrecognised responses', () => {
  const empty = parseList({ jobRequisitions: [], meta: { startSequence: 1, totalNumber: 0, links: [] } }, site);
  assert.deepEqual(empty, { jobs: [], total: 0, count: 0 });
  assert.throws(() => parseList({}, site), /jobRequisitions/);
  assert.throws(() => parseList({ jobRequisitions: [] }, site), /totalNumber/);
  assert.throws(() => parseDetail({ jobRequisitions: [] }, { sourceId: '1', url: 'https://example.org/', title: 'x' }), /requisitionDescription/);
});

test('adp: career centres and languages from params', () => {
  assert.deepEqual(sitesFrom({ cid: 'c', ccId: 'a' }), [{ cid: 'c', ccId: 'a', lang: 'en_CA' }]);
  assert.deepEqual(
    sitesFrom({ cid: 'c', ccId: ['a', 'b'], lang: ['fr_CA', 'en_CA'] }).map((s) => `${s.ccId}/${s.lang}`),
    ['a/fr_CA', 'b/fr_CA', 'a/en_CA', 'b/en_CA'],
  );
  assert.throws(() => sitesFrom({ cid: 'c' }), /cid and ccId/);
});
