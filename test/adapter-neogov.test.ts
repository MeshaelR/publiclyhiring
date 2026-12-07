import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/neogov.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('neogov: list fragment', () => {
  const { jobs, total } = parseList(fixture('neogov-list.html'), 'https://gjobs.neogov.ca');
  assert.equal(total, 17);
  assert.equal(jobs.length, 10); // first page
  const job = jobs[1];
  assert.equal(job.sourceId, '121376');
  assert.equal(job.title, 'Indigenous Recruitment and Relationship Development Coordinator');
  assert.equal(job.url, 'https://gjobs.neogov.ca/careers/loyalistcollege/jobs/121376/indigenous-recruitment-and-relationship-development-coordinator');
  assert.equal(job.locationRaw, 'Belleville, ON');
  assert.equal(job.typeRaw, 'Full-Time');
  assert.equal(job.salaryRaw, '$35.29 - $40.73 Hourly');
  assert.equal(job.reqId, '2026-00104');
  assert.equal(job.postedAt, '2026-12-01');
  assert.equal(job.closesAt, '2026-12-09');
  assert.equal(job.partial, true);
  assert.equal(jobs[0].closesAt, undefined); // "Continuous"
});

test('neogov: posting page', () => {
  const listed = parseList(fixture('neogov-list.html'), 'https://gjobs.neogov.ca').jobs[1];
  const job = parseDetail(fixture('neogov-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.match(job.descriptionHtml!, /Position Summary/);
  assert.ok(job.descriptionHtml!.length > 2000);
  assert.doesNotMatch(job.descriptionHtml!, /<script|entity-details-buttons/);
  assert.equal(job.typeRaw, 'Full-Time, Permanent');
  assert.equal(job.closesAt, '2026-12-09');
  assert.equal(job.postedAt, '2026-12-01');
});

test('neogov: unrecognised pages throw', () => {
  assert.throws(() => parseList('<html><body><h1>Sign in</h1></body></html>', 'https://gjobs.neogov.ca'), /neogov/);
  assert.throws(() => parseDetail('<html><body><h1>Not found</h1></body></html>', { sourceId: '1', url: 'x', title: 'x' }), /details-info/);
});
