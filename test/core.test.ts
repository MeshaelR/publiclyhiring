import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Http } from '../scraper/http.ts';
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

test('fetch layer: redirects are followed hop by hop, checked against robots.txt and paced', async () => {
  const { createServer } = await import('node:http');
  const seen: { path: string; at: number; method: string }[] = [];
  let token = 0;
  const server = createServer((req, res) => {
    seen.push({ path: req.url!, at: Date.now(), method: req.method! });
    if (req.url === '/robots.txt') return void res.end('User-agent: *\nDisallow: /private/\n');
    if (req.url === '/start') return void res.writeHead(302, { location: '/landed?session=1' }).end();
    if (req.url === '/landed?session=1') return void res.end('arrived');
    if (req.url === '/to-private') return void res.writeHead(302, { location: '/private/page' }).end();
    if (req.url === '/loop') return void res.writeHead(302, { location: '/loop' }).end();
    if (req.url === '/form') return void res.writeHead(303, { location: '/landed?session=1' }).end();
    // A session handshake that only works when nothing else is requested in between.
    if (req.url === '/session-start') return void res.writeHead(302, { location: `/session?t=${++token}` }).end();
    if (req.url?.startsWith('/session?t=')) {
      const previous = seen.at(-2)?.path;
      return void (previous === '/session-start' && req.url === `/session?t=${token}` ? res.end('in') : res.writeHead(302, { location: '/session-start' }).end());
    }
    if (req.url === '/latin') return void res.writeHead(200, { 'content-type': 'text/xml' }).end(Buffer.from('<?xml version="1.0" encoding="windows-1252"?><t>Montr\xe9al \x96 caf\xe9</t>', 'latin1'));
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  try {
    const http = new Http({ minDelayMs: 120, retries: 0 });
    const res = await http.get(base + '/start');
    assert.equal(res.text, 'arrived');
    assert.equal(res.url, base + '/landed?session=1', 'the final address is reported');
    const [first, second] = [seen.find((hit) => hit.path === '/start')!, seen.find((hit) => hit.path.startsWith('/landed'))!];
    assert.ok(second.at - first.at >= 100, 'the second hop waits its turn like any other request');

    await assert.rejects(http.get(base + '/to-private'), /robots\.txt disallows \/private\/page/);
    assert.equal(seen.some((hit) => hit.path === '/private/page'), false, 'a disallowed redirect target is never requested');

    const before = seen.length;
    await assert.rejects(http.get(base + '/loop'), /too many redirects/);
    assert.equal(seen.length - before, 6, 'a redirect loop stops after five hops');

    const posted = await http.postForm(base + '/form', { a: '1' });
    assert.equal(posted.text, 'arrived');
    assert.equal(seen.at(-1)!.method, 'GET', 'a redirected form post becomes a GET');

    const together = await Promise.all([http.get(base + '/session-start'), http.get(base + '/session-start'), http.get(base + '/session-start')]);
    assert.deepEqual(together.map((answer) => answer.text), ['in', 'in', 'in'], 'a same-site redirect is finished before the next request to that site');

    assert.equal((await http.get(base + '/latin')).text, '<?xml version="1.0" encoding="windows-1252"?><t>Montréal – café</t>');
  } finally {
    server.close();
  }
});
