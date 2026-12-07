// Greenhouse Job Board API parser against a saved Canada Infrastructure Bank response.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseJobs } from '../scraper/adapters/greenhouse.ts';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8'));

test('greenhouse: board jobs', () => {
  const data = fixture('greenhouse-jobs.json');
  const jobs = parseJobs(data);
  assert.equal(jobs.length, 8);
  assert.equal(jobs.length, data.meta.total);
  const job = jobs[0];
  assert.equal(job.sourceId, '5445725008');
  assert.equal(job.url, 'https://cib-bic.ca/en/jobs/?gh_jid=5445725008');
  assert.equal(job.title, 'Analyst, Business Systems – CRM');
  assert.equal(job.locationRaw, 'Toronto, Ontario');
  assert.equal(job.reqId, '157');
  assert.equal(job.postedAt, '2026-10-06');
  assert.equal(job.closesAt, undefined);
  assert.equal(job.partial, undefined);
  assert.match(job.descriptionHtml!, /^<p>Headquartered in Toronto/);
  assert.doesNotMatch(job.descriptionHtml!, /&lt;p&gt;/);
  assert.equal(jobs[1].locationRaw, 'Toronto, Ontario; Montréal, Quebec; Calgary, Alberta');
  assert.deepEqual(parseJobs({ jobs: [], meta: { total: 0 } }), []);
  assert.throws(() => parseJobs({ status: 404, error: 'Job not found' }), /no jobs array/);
});
