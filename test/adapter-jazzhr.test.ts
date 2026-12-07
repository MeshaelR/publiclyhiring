// JazzHR parsers against saved pages: County of Essex (list, posting), Perth County (empty list), ROM (posting with salary).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/jazzhr.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('jazzhr: career page list', () => {
  const { jobs, emptyNotice } = parseList(fixture('jazzhr-list.html'), 'https://countyofessex.applytojob.com');
  assert.equal(jobs.length, 6);
  assert.equal(emptyNotice, undefined);
  const job = jobs.find((j) => j.sourceId === 'OTPJ6S8RUn')!;
  assert.equal(job.title, 'SPH2026-22 Registered Nurse (RN) - Part Time');
  assert.equal(job.url, 'https://countyofessex.applytojob.com/apply/OTPJ6S8RUn/SPH202622-Registered-Nurse-RN-Part-Time');
  assert.equal(job.locationRaw, 'Leamington, ON, Canada');
  assert.equal(job.partial, true);
  assert.equal(new Set(jobs.map((j) => j.sourceId)).size, 6);
});

test('jazzhr: empty list needs the page to say so', () => {
  const empty = parseList(fixture('jazzhr-list-empty.html'), 'https://perthcounty.applytojob.com');
  assert.deepEqual(empty.jobs, []);
  assert.match(empty.emptyNotice!, /no open positions/i);
  assert.throws(() => parseList('<html><body><h1>Just a moment...</h1></body></html>', 'https://x.applytojob.com'), /no jobs list/);
  assert.throws(() => parseList('<html><body><div class="jobs-list"><h2 class="page-title">Current Openings</h2></div></body></html>', 'https://x.applytojob.com'), /no postings/);
});

test('jazzhr: posting page', () => {
  const listed = { sourceId: 'OTPJ6S8RUn', url: 'https://countyofessex.applytojob.com/apply/OTPJ6S8RUn/x', title: 'SPH2026-22 Registered Nurse (RN) - Part Time', partial: true };
  const job = parseDetail(fixture('jazzhr-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.typeRaw, 'Part Time');
  assert.equal(job.locationRaw, 'Leamington, ON, Canada');
  assert.equal(job.postedAt, '2026-12-01');
  assert.equal(job.closesAt, undefined);
  assert.equal(job.salaryRaw, undefined);
  assert.match(job.descriptionHtml!.trim(), /^<h1[^>]*>.*Registered Nurse \(RN\) - Part Time/);
  assert.doesNotMatch(job.descriptionHtml!, /resumator-application-form|<form/);

  const rom = parseDetail(fixture('jazzhr-detail-salary.html'), { sourceId: 'GKvyphZJFv', url: 'https://royalontariomuseum.applytojob.com/apply/GKvyphZJFv/x', title: 'x', partial: true });
  assert.equal(rom.title, 'Curatorial Project Director, Canada (24-month contract)');
  assert.equal(rom.salaryRaw, '$100,000 - $140,000 per year');
  assert.equal(rom.department, 'COLLECTIONS & RESEARCH');
  assert.equal(rom.typeRaw, 'Full Time');
  assert.equal(rom.postedAt, '2026-10-27');
  assert.throws(() => parseDetail('<html><body><p>Sorry, this position has been filled.</p></body></html>', listed), /no job description block/);
});
