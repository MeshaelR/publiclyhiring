import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/breezy.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

// Tarion had nothing open when this was written, so the fixtures come from Breezy's own demo board.
test('breezy: /json list', () => {
  const jobs = parseList(JSON.parse(fixture('breezy-list.json')));
  assert.equal(jobs.length, 3);
  const job = jobs[0];
  assert.equal(job.sourceId, '98323abf2296');
  assert.equal(job.url, 'https://breezy.breezy.hr/p/98323abf2296-employee-12');
  assert.equal(job.title, 'Employee #12');
  assert.equal(job.locationRaw, 'Chaos, FL');
  assert.equal(job.typeRaw, 'Other');
  assert.equal(job.department, 'Does Not Matter');
  assert.equal(job.postedAt, '2024-02-15');
  assert.equal(job.partial, true);
  assert.equal(jobs[2].typeRaw, 'Full-Time');
  assert.deepEqual(parseList([]), []); // what Tarion returned on 2026-12-07
  assert.throws(() => parseList({ error: 'not found' }), /array/);
});

test('breezy: position page', () => {
  const listed = parseList(JSON.parse(fixture('breezy-list.json')))[0];
  const job = parseDetail(fixture('breezy-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.descriptionHtml, '<p>Roses and Rainbows until 30 days in.</p>');
  assert.throws(() => parseDetail('<html><body><h1>Position not found</h1></body></html>', listed), /description/);
});
