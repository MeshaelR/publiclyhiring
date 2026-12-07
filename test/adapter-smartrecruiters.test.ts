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
  assert.equal(page.morePath, '/WilliamOslerHealthSystem1/api/more');

  const first = page.groups[0].jobs[0];
  assert.equal(first.sourceId, '744000144361864');
  assert.equal(first.title, 'Neurologist');
  assert.equal(first.reqId, 'REF9628X');
  assert.equal(first.typeRaw, 'Full-time');
  assert.equal(first.locationRaw, 'Brampton & Etobicoke, Canada');
  assert.equal(first.url, 'https://jobs.smartrecruiters.com/WilliamOslerHealthSystem1/744000144361864-neurologist');
  assert.equal(first.partial, true);
});

test('smartrecruiters: the rest of the list is read a page at a time', async () => {
  const more = parseItems(fixture('smartrecruiters-more.html'));
  assert.equal(more.length, 49);
  assert.equal(more[0].title, 'Building Equipment Operator - Etobicoke - Plant Maintenance');
  assert.equal(more[0].reqId, undefined, 'a missing reference is not stored as "undefined"');

  const requested: string[] = [];
  const ctx: any = {
    params: { company: 'WilliamOslerHealthSystem1' },
    http: {
      get: async (url: string) => {
        requested.push(url);
        if (url.endsWith('/WilliamOslerHealthSystem1')) return { text: fixture('smartrecruiters-page.html') };
        if (url.endsWith('page=0')) return { text: fixture('smartrecruiters-more.html') };
        if (url.endsWith('page=1')) return { text: fixture('smartrecruiters-more-2.html') };
        return { text: '' };
      },
    },
  };
  const result = await adapter.list(ctx);
  assert.equal(result.reportedTotal, 67);
  assert.equal(result.jobs.length, 67, 'postings shown on the page and again in the list are counted once');
  assert.deepEqual(requested, [
    'https://careers.smartrecruiters.com/WilliamOslerHealthSystem1',
    'https://careers.smartrecruiters.com/WilliamOslerHealthSystem1/api/more?search=&page=0',
    'https://careers.smartrecruiters.com/WilliamOslerHealthSystem1/api/more?search=&page=1',
  ]);
  assert.equal(result.jobs[0].locationRaw, 'Brampton & Etobicoke, Canada', 'the place a group names is kept');
});

test('smartrecruiters: a careers page shown as one plain list', () => {
  const page = parsePage(fixture('smartrecruiters-page-listed.html'));
  assert.equal(page.groups.length, 1);
  const [list] = page.groups;
  assert.equal(list.total, undefined, 'a plain list does not state its size');
  assert.equal(list.jobs.length, 49);
  assert.equal(page.morePath, '/HaltonHealthcare1/api/more');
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
