// SmartRecruiters adapter against saved copies of a real careers page, a "more jobs" answer and a posting page.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { adapter, parseItems, parsePage, parsePosting } from '../scraper/adapters/smartrecruiters.ts';
import { ScrapeError } from '../scraper/types.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');

test('smartrecruiters: careers page is read group by group', () => {
  const page = parsePage(fixture('smartrecruiters-page.html'));
  assert.deepEqual(page.groups.map((group) => [group.place, group.total, group.jobs.length]), [
    ['Brampton & Etobicoke, Canada', 2, 2],
    ['Brampton, Canada', 47, 9],
    ['Etobicoke & Brampton, Canada', 1, 1],
    ['Etobicoke, Canada', 12, 9],
    ['Toronto, Canada', 5, 5],
  ]);
  assert.equal(page.groupPages, 1);
  const brampton = page.groups[1];
  assert.deepEqual(brampton.more, { path: '/WilliamOslerHealthSystem1/api/more', type: 'location', value: 'Brampton, CA' });
  assert.equal(page.groups[0].more, undefined, 'a complete group has no "more jobs" link');

  const first = page.groups[0].jobs[0];
  assert.equal(first.sourceId, '744000144361864');
  assert.equal(first.title, 'Neurologist');
  assert.equal(first.reqId, 'REF9628X');
  assert.equal(first.typeRaw, 'Full-time');
  assert.equal(first.locationRaw, 'Brampton & Etobicoke, Canada');
  assert.equal(first.url, 'https://jobs.smartrecruiters.com/WilliamOslerHealthSystem1/744000144361864-neurologist');
  assert.equal(first.partial, true);
});

test('smartrecruiters: "more jobs" answer and the full list', async () => {
  const more = parseItems(fixture('smartrecruiters-more.html'), 'Brampton, Canada');
  assert.equal(more.length, 18);
  assert.equal(more[0].title, 'Registered Technologist - CT & X-Ray - Peel Memorial Centre');
  assert.equal(more[0].reqId, undefined, 'a missing reference is not stored as "undefined"');

  const requested: string[] = [];
  const ctx: any = {
    params: { company: 'WilliamOslerHealthSystem1' },
    http: {
      get: async (url: string) => {
        requested.push(url);
        if (url.endsWith('/WilliamOslerHealthSystem1')) return { text: fixture('smartrecruiters-page.html') };
        // Only the first extra page of the Brampton group was saved; every other request finds nothing new.
        return { text: url.includes('page=1&location=Brampton') ? fixture('smartrecruiters-more.html') : '' };
      },
    },
  };
  const result = await adapter.list(ctx);
  assert.equal(result.reportedTotal, 67);
  assert.equal(result.jobs.length, 38, 'postings the extra page repeats are counted once');
  assert.equal(new Set(result.jobs.map((job) => job.sourceId)).size, result.jobs.length);
  assert.ok(requested.includes('https://careers.smartrecruiters.com/WilliamOslerHealthSystem1/api/more?search=&page=1&location=Brampton%2C+CA'));
  assert.equal(requested.some((url) => url.includes('api.smartrecruiters.com')), false);
});

test('smartrecruiters: a careers page shown as one plain list', () => {
  const page = parsePage(fixture('smartrecruiters-page-listed.html'));
  assert.equal(page.groups.length, 1);
  const [list] = page.groups;
  assert.equal(list.total, undefined, 'a plain list does not state its size');
  assert.equal(list.jobs.length, 49);
  assert.deepEqual(list.more, { path: '/HaltonHealthcare1/api/more', type: '', value: '' });
  assert.equal(list.jobs[0].title, 'Pharmacist');
  assert.equal(list.jobs[0].reqId, 'REF4442Y');
  assert.equal(list.jobs[0].locationRaw, 'Oakville, Canada');
  assert.equal(list.jobs[0].department, 'OT Pharmacy Admin');
});

test('smartrecruiters: posting page', () => {
  const job = parsePosting(fixture('uhn-detail.html'), { sourceId: '1', url: 'https://jobs.smartrecruiters.com/x/1', title: 'From the list', partial: true });
  assert.equal(job.title, 'Anesthesia Assistant');
  assert.equal(job.partial, false);
  assert.equal(job.locationRaw, 'Toronto, Ontario');
  assert.equal(job.typeRaw, 'Full-time');
  assert.equal(job.department, 'Surgical Program');
  assert.equal(job.salaryRaw, '$47.90 to $59.87 per hour');
  assert.equal(job.closesAt, '2026-12-31');
  assert.match(job.descriptionHtml!, /<h3>Job Description<\/h3>/);
  assert.doesNotMatch(job.descriptionHtml!, /Company Description/);
});

test('smartrecruiters: an unrecognised page is an error, not an empty list', () => {
  assert.throws(() => parsePage('<html><body><h1>Maintenance</h1></body></html>'), (error: unknown) => error instanceof ScrapeError && error.kind === 'StructureChanged');
  assert.throws(() => parsePosting('<html><body></body></html>', { sourceId: '1', url: 'u', title: 't' }), (error: unknown) => error instanceof ScrapeError && error.kind === 'StructureChanged');
  assert.equal(parsePage('<html><body><p>There are no open positions at this time.</p></body></html>').emptyNotice, 'no open positions');
});
