// HiringPlatform (VidCruiter) parsers against saved City of Stratford pages.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/hiringplatform.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const base = 'https://stratford.hiringplatform.ca';

test('hiringplatform: board page', () => {
  const page = parseList(fixture('hiringplatform-list.html'), base);
  assert.equal(page.jobs.length, 10);
  assert.equal(page.next, '/list/careers?page=2');
  assert.deepEqual(page.jobs[0], {
    sourceId: '8b8a95fc-5c55-4a02-b66a-3a08550014a1',
    url: 'https://stratford.hiringplatform.ca/processes/8b8a95fc-5c55-4a02-b66a-3a08550014a1?locale=en',
    title: 'Lifeguard-in-Training (LIT)',
    categoryRaw: undefined,
    partial: true,
  });
  assert.throws(() => parseList('<html><body><h1>Sign in</h1></body></html>', base), /no job board/);
  assert.throws(() => parseList('<html><body><div class="vidcruiter-job-board"><p>Search</p></div></body></html>', base), /no sign that it is empty/);
  // Items the parser no longer recognises must not read as "nothing posted".
  assert.throws(() => parseList('<html><body><div class="vidcruiter-job-board"><div class="job"><a href="/processes/8b8a95fc-5c55-4a02-b66a-3a08550014a1">X</a></div><div class="paginate"></div></div></body></html>', base), /no recognisable items/);
});

test('hiringplatform: empty board (Town of Fort Erie)', () => {
  const empty = parseList(fixture('hiringplatform-list-empty.html'), 'https://forterie.hiringplatform.com');
  assert.deepEqual(empty.jobs, []);
  assert.equal(empty.next, undefined);
  assert.match(empty.emptyNotice!, /empty pager/);
});

test('hiringplatform: posting page', () => {
  const [listed] = parseList(fixture('hiringplatform-list.html'), base).jobs;
  const job = parseDetail(fixture('hiringplatform-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.title, 'Lifeguard-in-Training (LIT)');
  assert.equal(job.locationRaw, 'Stratford, Ontario');
  assert.match(job.descriptionHtml!, /Closing Deadline:(?:&nbsp;|\s)+January 11, 2027/);
  assert.match(job.descriptionHtml!, /Human Resources Department/);
  assert.doesNotMatch(job.descriptionHtml!, /Apply Now|vidcruiter-job-board-individual-header/);
  assert.throws(() => parseDetail('<html><body><p>This position is no longer available.</p></body></html>', listed), /no job container/);
});
