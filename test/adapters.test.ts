// Each adapter's parser is tested against a saved real response in scraper/fixtures/.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseGoogleFeed } from '../scraper/adapters/successfactors.ts';
import { parseDetail, parseList } from '../scraper/adapters/workday.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('successfactors: Google feed', () => {
  const jobs = parseGoogleFeed(fixture('successfactors-feed.xml'));
  assert.equal(jobs.length, 9);
  const job = jobs[0];
  assert.equal(job.sourceId, '608423117');
  assert.equal(job.title, 'Councillor Executive Assistant (Ward 1 & 5 )');
  assert.equal(job.locationRaw, 'BRAMPTON, ON, CA, L6Y4R2');
  assert.match(job.url, /^https:\/\/careers\.brampton\.ca\/job\//);
  assert.match(job.descriptionHtml!, /^<p><strong>Job Opening Number/);
  assert.throws(() => parseGoogleFeed('<!DOCTYPE html><html></html>'), /not RSS/);
});

test('workday: list and detail', () => {
  const jobs = parseList(JSON.parse(fixture('workday-list.json')), 'https://milton.wd10.myworkdayjobs.com/TownOfMilton', '2026-12-07');
  assert.equal(jobs.length, 20);
  assert.equal(jobs[0].sourceId, 'JR26-1433');
  assert.equal(jobs[0].url, 'https://milton.wd10.myworkdayjobs.com/TownOfMilton/job/Town-Hall/Executive-Assistant--Office-of-the-CAO_JR26-1433');
  assert.equal(jobs[0].postedAt, '2026-12-02');
  const full = parseDetail(JSON.parse(fixture('workday-detail.json')), jobs[0]);
  assert.equal(full.closesAt, '2027-01-04');
  assert.equal(full.typeRaw, 'Full time');
  assert.equal(full.reqId, 'JR26-1433');
  assert.ok(full.descriptionHtml!.length > 500);
  assert.throws(() => parseList({}, '', '2026-12-07'), /jobPostings/);
});
