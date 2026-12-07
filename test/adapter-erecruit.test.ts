import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseFeed } from '../scraper/adapters/erecruit.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const BASE = 'https://careers.niagarahealth.on.ca/eRecruit';

test('erecruit: feed', () => {
  const jobs = parseFeed(fixture('erecruit-feed.xml'), BASE);
  assert.equal(jobs.length, 8);
  const job = jobs[0];
  assert.equal(job.sourceId, '000000041084');
  assert.equal(job.url, `${BASE}/VacancyDetail.aspx?VacancyUID=000000041084`);
  assert.equal(job.title, 'SR CASE COSTING PERFORMANCE ADVISOR, FT');
  assert.equal(job.locationRaw, 'ST. CATHARINES SITE / HYBRID');
  assert.equal(job.typeRaw, 'FULL TIME');
  assert.equal(job.department, 'CORPORATE CASE COSTING');
  assert.equal(job.salaryRaw, '$55.320 per hour');
  assert.equal(job.reqId, '44060JF');
  assert.equal(job.postedAt, undefined); // the text states its own posting date
  assert.match(job.descriptionHtml!, /POSITION OBJECTIVE/);
  // No "POSTING DATE" line in this one, so the feed's pubDate is used.
  assert.equal(jobs[4].postedAt, '2026-10-21');
  assert.ok(jobs.every((j) => /^\d{12}$/.test(j.sourceId) && j.descriptionHtml!.length > 500));
});

test('erecruit: an empty feed is recognised, an unknown page throws', () => {
  const empty = '<?xml version="1.0"?><rss version="2.0"><channel /></rss><main><div id="pnlRSS"><title>Careers</title><description>Careers </description><link>x </link><ttl>60 </ttl></div></main>';
  assert.deepEqual(parseFeed(empty, BASE), []);
  assert.throws(() => parseFeed('<!DOCTYPE html><html><body>Login</body></html>', BASE), /pnlRSS/);
  assert.throws(() => parseFeed(empty.replace('</div>', '<h1>Nurse</h1><p>new layout</p></div>'), BASE), /heading/);
});
