// Try an adapter against a live career site without touching the data directory.
//
//   node scripts/probe-employer.ts <adapter> '<params as JSON>' [--details 3] [--place toronto] [--sector municipal] [--wide]
//   node scripts/probe-employer.ts --id city-of-brampton [--details 3]      (an employer already in sources/employers.json)
//
// Prints what the source returned and how each posting would be normalised.

import { readFileSync } from 'node:fs';
import { Http } from '../scraper/http.ts';
import { torontoToday } from '../scraper/normalize/dates.ts';
import { normalizeJob } from '../scraper/normalize/index.ts';
import { loadGazetteer } from '../scraper/normalize/place.ts';
import type { Adapter, Employer, Sector } from '../scraper/types.ts';

const argv = process.argv.slice(2);
const flag = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

let employer: Employer;
if (flag('id')) {
  const all: Employer[] = JSON.parse(readFileSync(new URL('../sources/employers.json', import.meta.url), 'utf8')).employers;
  const found = all.find((e) => e.id === flag('id'));
  if (!found) throw new Error(`no employer with id ${flag('id')}`);
  employer = found;
} else {
  const [adapterName, paramsJson] = argv;
  if (!adapterName || !paramsJson) {
    console.error("usage: node scripts/probe-employer.ts <adapter> '<params JSON>' [--details N] [--place id] [--sector s] [--wide]");
    process.exit(1);
  }
  employer = {
    id: 'probe', name: 'Probe', sector: (flag('sector') ?? 'municipal') as Sector, kind: 'Probe', place: flag('place') ?? 'toronto',
    careersUrl: 'https://example.org/', adapter: adapterName, params: JSON.parse(paramsJson), wide: argv.includes('--wide'),
  };
}

const module = await import(new URL(`../scraper/adapters/${employer.adapter}.ts`, import.meta.url).href);
const adapter: Adapter = module.adapter;
const http = new Http();
const gaz = loadGazetteer();
const today = torontoToday();
const ctx = { http, employer, params: (employer.params ?? {}) as Record<string, any>, known: () => false, log: (msg: string) => console.log('  log:', msg) };

const started = Date.now();
const result = await adapter.list(ctx);
console.log(`list: ${result.jobs.length} posting(s), reportedTotal=${result.reportedTotal ?? '—'}, evidence=${result.evidence ?? '—'}, ${http.requests} request(s), ${((Date.now() - started) / 1000).toFixed(1)}s`);

const details = Number(flag('details') ?? 2);
let dropped = 0;
for (const [index, listed] of result.jobs.entries()) {
  let raw = listed;
  if (adapter.detail && index < details) raw = await adapter.detail(ctx, raw);
  const normalized = normalizeJob(raw, employer, gaz, today);
  if (!normalized) { dropped++; continue; }
  const job = normalized.job;
  if (index < Math.max(details, 12)) {
    const salary = job.salary ? `${job.salary.min}-${job.salary.max}/${job.salary.unit}` : '-';
    console.log([job.sourceId, job.title.slice(0, 50), `${job.placeId} <${job.placeRaw.slice(0, 30)}>`, job.category, job.types.join('+') || '-', salary, `closes ${job.closesAt ?? '-'}`, `posted ${job.postedAt ?? '-'}`, `${job.descLen} chars`].join(' | '));
    if (index < details) console.log(`   url: ${job.url}\n   excerpt: ${job.excerpt.slice(0, 160)}`);
  }
}
if (dropped) console.log(`${dropped} posting(s) outside the coverage area (or unusable)`);
console.log(`${http.requests} request(s) in total`);
