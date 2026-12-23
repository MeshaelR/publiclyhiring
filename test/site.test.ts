// Search logic, the publish gate, and a full build of a small sample site.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadGazetteer } from '../scraper/normalize/place.ts';
import { normalizeJob } from '../scraper/normalize/index.ts';
import { reconcile } from '../scraper/reconcile.ts';
import { Store } from '../scraper/store.ts';
import { loadEmployers } from '../scraper/run.ts';
import { checkRun, failingReport } from '../scripts/gate.ts';
import { verify } from '../scripts/verify-dist.ts';
import { loadModel } from '../site/model.ts';
import { buildSearchIndex } from '../site/searchindex.ts';
import { countFilters, decodeIndex, describe, nearestPlace, parseParams, resolveWhere, search, toParams } from '../site/shared/search-core.js';

const TODAY = '2026-12-07';
const LONG = '<p>' + 'You will plan, deliver and report on municipal services for residents, working with colleagues across departments. '.repeat(4) + '</p>';

/** A small data folder built through the real normaliser and store, so the test exercises the same path as a run. */
function sampleData(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ph-data-'));
  const store = new Store(dir);
  const gaz = loadGazetteer();
  const employers = new Map(loadEmployers().map((employer) => [employer.id, employer]));
  const postings: Record<string, any[]> = {
    'city-of-brampton': [
      { sourceId: '101', url: 'https://careers.brampton.ca/job/101', title: 'STORMWATER TECHNICIAN', locationRaw: 'Brampton, ON', postedAt: '2026-12-06', closesAt: '2026-12-18', descriptionHtml: LONG + '<p>Salary: $68,468 - $85,585 per year. Full-time permanent.</p>' },
      { sourceId: '102', url: 'https://careers.brampton.ca/job/102', title: 'Summer Student, Parks (Req 4455)', locationRaw: 'Brampton', postedAt: '2026-11-20', descriptionHtml: LONG + '<p>Hourly rate: $19.50 per hour. Summer student position.</p>' },
      { sourceId: '103', url: 'https://careers.brampton.ca/job/103', title: 'Planner II', locationRaw: 'Brampton', descriptionHtml: '<p>Short.</p>' },
    ],
    'city-of-toronto': [
      { sourceId: '201', url: 'https://jobs.toronto.ca/job/201', title: 'Civil Engineer', locationRaw: 'Toronto, ON', postedAt: '2026-12-01', descriptionHtml: LONG + '<p>$105,000 to $125,000 annually. Hybrid work. Bilingual (English and French) is required.</p>' },
    ],
    'university-of-toronto': [
      { sourceId: '301', url: 'https://jobs.utoronto.ca/job/301', title: 'Registered Nurse', locationRaw: 'Mississauga, ON', postedAt: '2026-12-05', descriptionHtml: LONG },
    ],
  };
  let open = 0;
  const health: Record<string, any> = {};
  for (const [id, raws] of Object.entries(postings)) {
    const employer = employers.get(id)!;
    const jobs = [];
    for (const raw of raws) {
      const result = normalizeJob(raw, employer, gaz, TODAY)!;
      store.writeDesc(id, result.job.localId, result.descHtml);
      jobs.push(result.job);
    }
    const state = reconcile(null, jobs);
    // Pretend one posting was found on a later run, so "new since your last visit" has something to count.
    if (id === 'city-of-toronto') delete state.jobs[0].bootstrap;
    store.writeState({ employerId: id, jobs: state.jobs });
    open += state.jobs.length;
    health[id] = { status: 'ok', lastAttempt: '2026-12-07T15:00Z', lastOk: '2026-12-07T15:00Z', open: state.jobs.length, failures: 0, history: [state.jobs.length] };
  }
  store.writeHealth(health);
  store.writeMeta({ lastRun: '2026-12-07T15:00Z', openJobs: open });
  return dir;
}

test('search: filters, distance, sorting and the address-bar round trip', () => {
  const dataDir = sampleData();
  try {
    const model = loadModel({ dataDir, siteUrl: 'https://example.test', today: TODAY });
    assert.equal(model.jobs.length, 5);
    const index = decodeIndex(JSON.parse(buildSearchIndex(model)));
    const run = (query: string) => search(index, parseParams(query), TODAY);
    const titles = (query: string) => run(query).jobs.map((job: any) => job.title);

    assert.equal(run('').jobs.length, 5);
    assert.deepEqual(titles('q=stormwater'), ['Stormwater Technician']);
    assert.deepEqual(titles('q=engineers'), ['Civil Engineer'], 'plural matches singular');
    assert.deepEqual(titles('q=brampton+planner'), ['Planner II'], 'employer and place words count');
    assert.deepEqual(titles('where=Mississauga'), ['Registered Nurse']);
    assert.equal(run('where=Brampton&km=25').jobs.length, 4, 'Brampton plus Mississauga within 25 km');
    assert.equal(run('where=Brampton&km=50').jobs.length, 5);
    assert.equal(run('where=Peel').where!.kind, 'region');
    assert.equal(run('where=Peel').jobs.length, 4);
    assert.equal(run('where=GTA').where!.kind, 'area');
    assert.equal(run('where=greater+toronto+area').jobs.length, model.byArea.get('gta')!.length);
    assert.match(run('where=GTA&km=25').note, /whole area/);
    assert.match(run('where=Atlantis').note, /don’t know a place/);
    assert.equal(run('where=Atlantis').jobs.length, 5);
    assert.deepEqual(titles('sector=gov').includes('Registered Nurse'), false, 'a university is not government');
    assert.deepEqual(titles('sector=education'), ['Registered Nurse']);
    assert.deepEqual(titles('student=1'), ['Summer Student, Parks']);
    assert.deepEqual(titles('french=1'), ['Civil Engineer']);
    assert.deepEqual(titles('remote=1'), ['Civil Engineer']);
    assert.deepEqual(titles('min=100000'), ['Civil Engineer']);
    assert.deepEqual(titles('pay=1&sort=pay'), ['Civil Engineer', 'Stormwater Technician', 'Summer Student, Parks']);
    assert.equal(titles('sort=closing')[0], 'Stormwater Technician');
    assert.deepEqual(titles('days=3'), ['Stormwater Technician', 'Registered Nurse']);
    assert.deepEqual(titles('since=2026-12-01'), ['Civil Engineer'], 'only postings found after the first read count as new');
    assert.equal(titles('where=Toronto&sort=near')[0], 'Civil Engineer');
    assert.deepEqual(titles('employer=City+of+Toronto'), ['Civil Engineer']);
    assert.deepEqual(titles('cat=engineering'), ['Civil Engineer']);

    const job = run('q=stormwater').jobs[0];
    assert.equal(job.path, model.jobs.find((item) => item.title === 'Stormwater Technician')!.path, 'the browser rebuilds the same page address');
    assert.deepEqual(job.salary, { min: 68468, max: 85585, unit: 'year' });

    const state = parseParams('q=nurse&where=Toronto&km=25&sector=gov&student=1&sort=pay&bogus=1&km2=5');
    assert.equal(toParams(state).toString(), 'q=nurse&where=Toronto&km=25&sector=gov&student=1&sort=pay');
    assert.equal(countFilters(state), 2);
    assert.equal(describe(state), '“nurse”, Government only, Student / co-op within 25 km of Toronto');
    assert.equal(parseParams('km=7&sector=nope&sort=x&since=yesterday').km, 0);
    assert.equal((resolveWhere(index, 'bramp') as any).place.name, 'Brampton');
    assert.equal(nearestPlace(index, 43.65, -79.38)!.place.name, 'Toronto');
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('publish gate: refuses a broken run, reports sources that keep failing', () => {
  const ok = { status: 'ok', failures: 0, lastOk: '2026-12-07T10:00Z', open: 10 };
  const failed = (failures: number) => ({ status: 'failed', failures, lastOk: '2026-12-01T10:00Z', open: 10, error: 'HttpError: 503 | upstream' });
  assert.deepEqual(checkRun({ openJobs: 950, prevOpenJobs: 1000 }, { a: ok, b: ok, c: ok, d: failed(1) }), []);
  assert.match(checkRun({ openJobs: 950, prevOpenJobs: 1000 }, { a: ok, b: failed(1), c: failed(1) })[0], /2 of 3 sources failed/);
  assert.match(checkRun({ openJobs: 500, prevOpenJobs: 1000 }, { a: ok })[0], /fell from 1000 to 500/);
  assert.deepEqual(checkRun({ openJobs: 20, prevOpenJobs: 60 }, { a: ok }), [], 'small totals are not judged');
  assert.match(checkRun({}, {})[0], /no sources were read/);
  assert.equal(failingReport({ a: ok, b: failed(2) }), '');
  const report = failingReport({ a: ok, b: failed(5), 'link': { status: 'link-only', failures: 0, lastOk: null, open: 0 } });
  assert.match(report, /\| `b` \| 5 \| 2026-12-01T10:00Z \| HttpError: 503 \/ upstream \|/);
});

test('build: a sample site builds and passes every publish check', () => {
  const dataDir = sampleData();
  const outDir = mkdtempSync(join(tmpdir(), 'ph-dist-'));
  try {
    execFileSync(process.execPath, ['site/build.ts', '--data', dataDir, '--out', outDir, '--today', TODAY], { env: { ...process.env, SITE_URL: 'https://example.test' }, stdio: 'pipe' });
    const report = verify(outDir);
    assert.deepEqual(report.problems, []);
    assert.equal(report.jobPages, 4, 'the posting with almost no text gets no job markup');

    const jobDir = join(outDir, 'jobs', 'city-of-brampton');
    const slug = readdirSync(jobDir).find((name) => name.startsWith('stormwater-technician'))!;
    const page = readFileSync(join(jobDir, slug, 'index.html'), 'utf8');
    assert.match(page, /<h1>Stormwater Technician<\/h1>/);
    assert.match(page, /"@type":"JobPosting"/);
    assert.match(page, /"validThrough":"2026-12-18T23:59:59-05:00"/);
    assert.match(page, /"minValue":68468,"maxValue":85585/);
    assert.match(page, /rel="noopener nofollow">Apply on careers\.brampton\.ca</);
    assert.match(page, /<link rel="canonical" href="https:\/\/example\.test\/jobs\/city-of-brampton\/stormwater-technician-101\/">/);

    const stub = readFileSync(join(jobDir, readdirSync(jobDir).find((name) => name.startsWith('planner'))!, 'index.html'), 'utf8');
    assert.match(stub, /<meta name="robots" content="noindex,follow">/);
    assert.doesNotMatch(stub, /"@type":"JobPosting"/);

    const sitemap = readFileSync(join(outDir, 'sitemaps', 'jobs-1.xml'), 'utf8');
    assert.equal((sitemap.match(/<url>/g) ?? []).length, 4);
    assert.match(readFileSync(join(outDir, 'feeds', 'all.xml'), 'utf8'), /<title>Stormwater Technician, City of Brampton \(Brampton\)<\/title>/);
    const summary = JSON.parse(readFileSync(join(outDir, 'summary.json'), 'utf8'));
    assert.equal(summary.site, 'public-jobs');
    assert.equal(summary.url, 'https://example.test/');
    assert.equal(summary.openJobs, 5);
    assert.match(readFileSync(join(outDir, '_headers'), 'utf8'), /\/summary\.json\n  Access-Control-Allow-Origin: \*/);
    assert.match(readFileSync(join(outDir, 'index.html'), 'utf8'), /data-added="\{&quot;2026-12-07&quot;:1\}"/);
    assert.match(readFileSync(join(outDir, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/example\.test\/sitemap\.xml/);
    const gta = readFileSync(join(outDir, 'gta', 'index.html'), 'utf8');
    assert.match(gta, /<h1>Public-sector jobs in the GTA<\/h1>/);
    assert.match(gta, /<svg viewBox="0 0 720 \d+" role="img"/);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(outDir, { recursive: true, force: true });
  }
});
