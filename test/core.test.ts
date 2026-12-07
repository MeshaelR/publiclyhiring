import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconcile } from '../scraper/reconcile.ts';
import { isAllowed, parseRobots } from '../scraper/robots.ts';
import type { Job } from '../scraper/types.ts';

const job = (sourceId: string, over: Partial<Job> = {}): Job => ({
  key: `clerk-${sourceId}`, employerId: 'x', sourceId, localId: sourceId, slug: 'clerk', url: 'https://x.example/' + sourceId, title: 'Clerk', titleRaw: 'Clerk',
  placeId: 'toronto', placeRaw: '', workMode: null, types: [], student: false, french: false, salary: null, category: 'administration', reqId: null,
  postedAt: null, firstSeen: '2026-12-07', closesAt: null, excerpt: '', descHash: null, descLen: 0, ...over,
});

test('reconcile: first read is a bootstrap, later postings are new', () => {
  const first = reconcile(null, [job('1'), job('2')]);
  assert.equal(first.jobs.length, 2);
  assert.ok(first.jobs.every((j) => j.bootstrap));
  const second = reconcile(first.jobs, [job('1'), job('2'), job('3', { firstSeen: '2026-12-08' })]);
  assert.deepEqual(second.opened.map((j) => j.sourceId), ['3']);
  assert.equal(second.jobs.find((j) => j.sourceId === '3')!.bootstrap, undefined);
});

test('reconcile: URL and first-seen survive a title change; closing needs two misses', () => {
  const first = reconcile(null, [job('1'), job('2')]).jobs;
  const renamed = reconcile(first, [job('1', { key: 'senior-clerk-1', slug: 'senior-clerk', title: 'Senior Clerk', firstSeen: '2026-12-09' })]);
  const kept = renamed.jobs.find((j) => j.sourceId === '1')!;
  assert.equal(kept.key, 'clerk-1');
  assert.equal(kept.title, 'Senior Clerk');
  assert.equal(kept.firstSeen, '2026-12-07');
  assert.equal(renamed.closed.length, 0);
  assert.equal(renamed.jobs.find((j) => j.sourceId === '2')!.miss, 1);
  const gone = reconcile(renamed.jobs, [job('1')]);
  assert.deepEqual(gone.closed.map((j) => j.sourceId), ['2']);
  const back = reconcile(renamed.jobs, [job('1'), job('2')]);
  assert.equal(back.jobs.find((j) => j.sourceId === '2')!.miss, undefined);
});

test('reconcile: duplicate keys are made unique', () => {
  const out = reconcile(null, [job('1', { key: 'clerk-a' }), job('2', { key: 'clerk-a' })]);
  assert.deepEqual(out.jobs.map((j) => j.key).sort(), ['clerk-a', 'clerk-a-2']);
});

test('robots: longest match wins, own group preferred', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /\nAllow: /list/*\nAllow: /processes/*\n\nUser-agent: BadBot\nDisallow: /', 'PubliclyHiringBot');
  assert.equal(isAllowed(rules, '/list/careers'), true);
  assert.equal(isAllowed(rules, '/admin'), false);
  const sf = parseRobots('User-agent: *\nDisallow: /services/\nDisallow: /applybutton/', 'PubliclyHiringBot');
  assert.equal(isAllowed(sf, '/googlefeed.xml'), true);
  assert.equal(isAllowed(sf, '/services/rss/job/'), false);
  const own = parseRobots('User-agent: *\nAllow: /\n\nUser-agent: PubliclyHiringBot\nDisallow: /', 'PubliclyHiringBot');
  assert.equal(isAllowed(own, '/jobs'), false);
  const hr = parseRobots('User-agent: *\nAllow: /hr/ats/Posting/view/*\nDisallow: /', 'PubliclyHiringBot');
  assert.equal(isAllowed(hr, '/hr/ats/JobSearch/viewAll'), false);
  assert.equal(isAllowed(hr, '/hr/ats/Posting/view/123'), true);
});
