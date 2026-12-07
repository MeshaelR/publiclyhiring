// Talcura parsers against saved pages from sunnybrook.talcura.com and opb.talcura.com.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { emptyMessage, nextPageForm, parseDetail, parseList, parsePager, splitReference } from '../scraper/adapters/talcura.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const SUNNYBROOK = 'https://sunnybrook.talcura.com';

test('talcura: first page of a paged list', () => {
  const html = fixture('talcura-list.html');
  const jobs = parseList(html, SUNNYBROOK);
  assert.equal(jobs.length, 10);
  const job = jobs[0];
  assert.equal(job.sourceId, '15651');
  assert.equal(job.url, 'https://sunnybrook.talcura.com/Cands/Job.aspx?JobId=15651');
  // "Featured" badge and trailing reference number are not part of the title.
  assert.equal(job.title, 'Registered Nurse - Fall 2026/Winter 2027 Critical Care Sponsorship - Regular Full-time');
  assert.equal(job.reqId, '2026-18701');
  assert.equal(job.typeRaw, 'Regular full-time');
  assert.equal(job.locationRaw, undefined);
  assert.equal(job.postedAt, '2026-09-08');
  assert.equal(job.partial, true);
  assert.ok(jobs.every((j) => /^\d+$/.test(j.sourceId) && j.postedAt));

  const pager = parsePager(html)!;
  assert.equal(pager.from, 1);
  assert.equal(pager.to, 10);
  assert.ok(pager.total > 400);

  const next = nextPageForm(html, 'https://sunnybrook.talcura.com/Cands/Jobs.aspx?session=abc')!;
  assert.match(next.action, /^https:\/\/sunnybrook\.talcura\.com\/Cands\/Jobs\.aspx\?session=/);
  assert.equal(next.fields.__EVENTTARGET, 'ctl00$ContentPlaceHolder1$dpJobsPager$ctl02$NextButton');
  assert.ok(next.fields.__VIEWSTATE.length > 100);
  assert.ok(next.fields.__EVENTVALIDATION);
});

test('talcura: list that fits on one page', () => {
  const html = fixture('talcura-list-onepage.html');
  const jobs = parseList(html, 'https://opb.talcura.com');
  assert.equal(jobs.length, 8);
  assert.equal(jobs[0].sourceId, '2886');
  assert.equal(jobs[0].title, 'Client Service Associate');
  assert.equal(jobs[0].locationRaw, 'Toronto, Ontario, CA');
  assert.equal(jobs[0].typeRaw, 'Full-Time');
  assert.equal(jobs[0].postedAt, '2026-11-30');
  assert.equal(parsePager(html), null);
  assert.equal(nextPageForm(html, 'https://opb.talcura.com/Cands/Jobs.aspx'), null);
});

test('talcura: empty list and unrecognised pages', () => {
  const html = fixture('talcura-list-empty.html');
  assert.deepEqual(parseList(html, 'https://opb.talcura.com'), []);
  assert.match(emptyMessage(html), /^There are no openings at this time/);
  assert.equal(emptyMessage(fixture('talcura-list.html')), '');
  assert.throws(() => parseList('<!DOCTYPE html><html><head><title>Sign In</title></head><body></body></html>', SUNNYBROOK), /not a Talcura page \(Sign In\)/);
  // A Talcura page with neither postings nor the "no openings" message is not an empty list.
  assert.throws(() => parseList(html.replace(/<p class="empty">[\s\S]*?<\/p>/, ''), SUNNYBROOK), /no postings and no "no results" message/);
  assert.throws(() => parseDetail(html, { sourceId: '1', url: 'x', title: 'x' }), /no title or description/);
});

test('talcura: posting page', () => {
  const listed = { sourceId: '16292', url: `${SUNNYBROOK}/Cands/Job.aspx?JobId=16292`, title: 'From the list', partial: true };
  const job = parseDetail(fixture('talcura-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.title, 'Community Ambassador - North Toronto Ontario Health Team - Temporary part-time');
  assert.equal(job.reqId, '2026-19511');
  assert.equal(job.locationRaw, 'Toronto, ON, Canada');
  assert.equal(job.typeRaw, 'Temporary part-time');
  assert.equal(job.salaryRaw, '$31.424/hour - $40.326/hour');
  assert.equal(job.department, 'North Toronto Ontario Health Team');
  assert.equal(job.postedAt, '2026-12-04');
  assert.match(job.descriptionHtml!, /^<ul><li>Department: North Toronto Ontario Health Team<\/li><li>FTE Status: 0\.20<\/li>/);
  assert.match(job.descriptionHtml!, /<li>Contract ends: 3\/31\/2027<\/li>/);
  assert.match(job.descriptionHtml!, /Position Summary/);
  // Site chrome stays out: no apply buttons, no "other jobs" list, no scripts.
  assert.doesNotMatch(job.descriptionHtml!, /Apply Now|Other Jobs You May|<script|Salary Range|Date Posted/);
});

test('talcura: reference number on the end of a title', () => {
  assert.deepEqual(splitReference('Registered Nurse - Operating Room - Regular Full-Time 2026-19475'), { title: 'Registered Nurse - Operating Room - Regular Full-Time', reference: '2026-19475' });
  assert.deepEqual(splitReference('Ambulance Communications Officer I - Regular part-time - 2026-19439'), { title: 'Ambulance Communications Officer I - Regular part-time', reference: '2026-19439' });
  assert.deepEqual(splitReference('Client Service Associate'), { title: 'Client Service Associate' });
});
