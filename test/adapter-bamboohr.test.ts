// BambooHR parsers against saved City of Hamilton responses.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseDetail, parseList } from '../scraper/adapters/bamboohr.ts';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8'));

test('bamboohr: careers list', () => {
  const jobs = parseList(fixture('bamboohr-list.json'), 'https://cityofhamilton.bamboohr.com');
  assert.equal(jobs.length, 31);
  assert.deepEqual(jobs[0], {
    sourceId: '1381',
    url: 'https://cityofhamilton.bamboohr.com/careers/1381',
    title: 'Solicitor- Dispute Resolution',
    reqId: '31287',
    locationRaw: 'Hamilton, Ontario',
    department: 'Corporate Services',
    typeRaw: 'Permanent, Full-Time; Hybrid',
    partial: true,
  });
  assert.ok(jobs.every((job) => !/^job id/i.test(job.title)));
  assert.deepEqual(parseList({ meta: { totalCount: 0 }, result: [] }, 'https://x.bamboohr.com'), []);
  assert.throws(() => parseList({ error: 'not found' }, 'https://x.bamboohr.com'), /no result array/);
});

test('bamboohr: opening detail', () => {
  const [listed] = parseList(fixture('bamboohr-list.json'), 'https://cityofhamilton.bamboohr.com');
  const job = parseDetail(fixture('bamboohr-detail.json'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.postedAt, '2025-08-01');
  assert.equal(job.salaryRaw, '$131,309.36-$183,157.52 per annum');
  assert.equal(job.typeRaw, 'Permanent, Full-Time; Hybrid');
  assert.equal(job.title, 'Solicitor- Dispute Resolution');
  assert.ok(job.descriptionHtml!.length > 2000);
  assert.throws(() => parseDetail({ result: {} }, listed), /jobOpening/);
});
