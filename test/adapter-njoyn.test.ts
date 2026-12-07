// Njoyn parsers against saved responses: TPL feed, BWG Library listing, Oshawa and Carleton posting pages.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { feedMissing, isChallenge, parseDetail, parseFeed, parseListing } from '../scraper/adapters/njoyn.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const tpl = { host: 'tpl.njoyn.com', cl: 'CL', clid: '124455' };

test('njoyn: RSS feed', () => {
  const jobs = parseFeed(fixture('njoyn-feed.xml'), tpl);
  assert.equal(jobs.length, 8);
  assert.deepEqual(jobs[0], {
    sourceId: 'J1226-0049',
    url: 'https://tpl.njoyn.com/CL/xweb/xweb.asp?clid=124455&page=jobdetails&jobid=J1226-0049&BRID=328108&SBDID=1&LANG=1',
    title: 'Page (Sunday Worker Position)',
    reqId: 'J1226-0049',
    locationRaw: 'Toronto, ON',
    postedAt: '2026-12-03',
    partial: true,
  });
  // An empty channel is a real "nothing posted"; anything else that is not RSS is not.
  assert.deepEqual(parseFeed('<?xml version="1.0"?><rss version="2.0"><channel CLID="1"><title>x</title></channel></rss>', tpl), []);
  assert.throws(() => parseFeed('<!DOCTYPE html><html><body>Server Error</body></html>', tpl), /not RSS/);
  assert.throws(() => parseFeed('<html><head><title>Radware Page</title></head></html>', tpl), /bot check/);
  assert.ok(feedMissing('Missing setup: 126454 - 3984.1'));
  assert.ok(!feedMissing(fixture('njoyn-feed.xml')));
});

test('njoyn: listing page', () => {
  const page = parseListing(fixture('njoyn-listing.html'), { host: 'bwg.njoyn.com', cl: 'CL', clid: '126454' });
  assert.equal(page.jobs.length, 1);
  assert.equal(page.pages, 1);
  const job = page.jobs[0];
  assert.equal(job.sourceId, 'J1126-0385');
  assert.equal(job.title, 'Student Page');
  assert.equal(job.url, 'https://bwg.njoyn.com/CL/xweb/xweb.asp?clid=126454&page=jobdetails&jobid=J1126-0385&BRID=328006&SBDID=1&LANG=1');
  assert.equal(job.typeRaw, 'Permanent Part Time');
  assert.equal(job.categoryRaw, 'Library');
  assert.equal(job.closesAt, '2026-12-08');
  assert.match(page.formAction, /^xweb\.asp\?tbtoken=/);
  assert.equal(page.formFields.Inp_ItemsPerPage, '50');

  const none = parseListing('<html><body><p>There are currently no positions posted which meet your search criteria.</p></body></html>', tpl);
  assert.deepEqual(none.jobs, []);
  assert.ok(none.empty);
  assert.throws(() => parseListing('<html><body><h1>Welcome</h1></body></html>', tpl), /no results table/);
  assert.ok(isChallenge('<html><head><title>Radware Page</title></head><body>Verifying your browser before proceeding...</body></html>'));
});

test('njoyn: posting page (current markup)', () => {
  const listed = { sourceId: 'J1226-0062', url: 'https://cityofoshawa.njoyn.com/x', title: 'Temporary Full-Time Seasonal Labourer - Parks', locationRaw: 'Oshawa, ON', partial: true };
  const job = parseDetail(fixture('njoyn-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.typeRaw, 'Temporary Full Time');
  assert.equal(job.categoryRaw, 'Operations');
  assert.equal(job.department, 'Community and Operations Services');
  assert.equal(job.salaryRaw, '$30.38 - $34.47/Hour');
  assert.equal(job.postedAt, '2026-12-04');
  assert.equal(job.closesAt, '2027-01-03');
  assert.equal(job.locationRaw, 'Oshawa, ON');
  assert.match(job.descriptionHtml!, /<p><strong>Closing Date: <\/strong>January 3, 2027<\/p>/);
  assert.ok(job.descriptionHtml!.length > 5000);
  assert.doesNotMatch(job.descriptionHtml!, /I am interested|a2a_kit|<input/);
});

test('njoyn: posting page (classic markup, day-first dates)', () => {
  const job = parseDetail(fixture('njoyn-detail-classic.html'), { sourceId: 'J1126-0084', url: 'https://carleton.njoyn.com/x', title: 'Recreation Program Coordinator', partial: true });
  assert.equal(job.typeRaw, 'Continuing Full Time');
  assert.equal(job.department, 'Athletics');
  assert.equal(job.salaryRaw, '$66,488.00 - $72,613.00/Year');
  assert.equal(job.postedAt, '2026-12-02');
  assert.equal(job.closesAt, '2027-01-10');
  assert.match(job.descriptionHtml!, /Duties and Responsibilities/);
  assert.throws(() => parseDetail('<html><body><p>EB02 Unexpected Error. Please try again.</p></body></html>', job), /no content form/);
});
