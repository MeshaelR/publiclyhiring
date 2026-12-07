// Taleo Business Edition parsers against saved responses: Niagara College feed, Ottawa Community Housing
// and City of Kawartha Lakes posting pages.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseFeed } from '../scraper/adapters/taleo.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('taleo: RSS feed', () => {
  const jobs = parseFeed(fixture('taleo-feed.xml'));
  assert.equal(jobs.length, 5);
  const job = jobs[0];
  assert.equal(job.sourceId, '2755');
  assert.equal(job.title, 'Hairstyling Technologist');
  assert.equal(job.url, 'https://tre.tbe.taleo.net/tre01/ats/careers/v2/viewRequisition?org=NIAGARACOLLEGE&cws=38&rid=2755');
  assert.equal(job.locationRaw, 'Welland Campus');
  assert.equal(job.department, 'School of Trades');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.partial, true);
  assert.match(job.descriptionHtml!, /^<p>Located in the heart of the Niagara Region/);
  assert.deepEqual(parseFeed('<?xml version="1.0"?><rss version="2.0"><channel><title>Job Feed</title></channel></rss>'), []);
  // An unknown career site redirects to an HTML error page.
  assert.throws(() => parseFeed('<!DOCTYPE HTML><html><head><title>Come Back Soon</title></head></html>'), /not RSS/);
});

test('taleo: posting page with requisition fields', () => {
  const listed = { sourceId: '840', url: 'https://tre.tbe.taleo.net/x', title: 'Senior Advisor, External Relations (Permanent)', locationRaw: 'Ottawa, Nepean, ON', partial: true };
  const job = parseDetail(fixture('taleo-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.closesAt, '2026-12-20'); // "Closing Date (DD/MM/YY): 20/12/2026"
  assert.equal(job.typeRaw, 'Full-time, Permanent');
  assert.equal(job.salaryRaw, '$117,707.91 – $146,710.16 Annually');
  assert.equal(job.reqId, '840');
  assert.equal(job.department, 'People, Communications and Strategy');
  assert.equal(job.locationRaw, 'Ottawa, Nepean, ON'); // the feed's, which names the city
  assert.match(job.descriptionHtml!, /Join us at Ottawa Community Housing/);
  assert.match(job.descriptionHtml!, /<p><strong>Salary Range: <\/strong>/);
  assert.doesNotMatch(job.descriptionHtml!, /Apply Now|back-button|social-share/);
});

test('taleo: posting page with header fields', () => {
  const job = parseDetail(fixture('taleo-detail-header.html'), { sourceId: '3201', url: 'https://tre.tbe.taleo.net/x', title: 'Payroll Administrator', partial: true });
  assert.equal(job.closesAt, '2027-01-08'); // header "January 8, 2027"; the free-text "08/01/2027" is ambiguous on its own
  assert.equal(job.typeRaw, 'Permanent Full time');
  assert.equal(job.locationRaw, 'Lindsay, ON');
  assert.match(job.descriptionHtml!, /^<p><strong>Closing date: <\/strong>January 8, 2027<\/p>/);
  assert.match(job.descriptionHtml!, /Job Brief/);
});

test('taleo: unrecognised posting page', () => {
  const listed = { sourceId: '1', url: 'https://tre.tbe.taleo.net/x', title: 'T', partial: true };
  assert.throws(() => parseDetail('<html><body><h1>Come Back Soon</h1></body></html>', listed), /no job header/);
  // With the feed's text at hand the posting is still usable.
  const job = parseDetail('<html><body><h1>Come Back Soon</h1></body></html>', listed, '<p>From the feed</p>');
  assert.equal(job.descriptionHtml, '<p>From the feed</p>');
  assert.equal(job.partial, false);
});
