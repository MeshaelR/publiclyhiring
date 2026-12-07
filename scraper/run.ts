// Reads every employer's career system and updates the data directory.
//
//   node scraper/run.ts                       all enabled employers
//   node scraper/run.ts --only city-of-x,y    just these employers
//   node scraper/run.ts --adapter workday     just one career system
//   options: --data <dir> (default ./data)  --max-details <n> (per employer, default 600)
//            --concurrency <n> (default 12)  --dry-run (read and report, write nothing)
//
// One source failing never blocks the others: its previous postings are kept and it is marked failed.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adapters } from './adapters/index.ts';
import { Http } from './http.ts';
import { torontoToday } from './normalize/dates.ts';
import { normalizeJob } from './normalize/index.ts';
import { loadGazetteer, resolvePlace } from './normalize/place.ts';
import { reconcile } from './reconcile.ts';
import { Store, type JobEvent } from './store.ts';
import { ScrapeError, type Employer, type Job, type RawJob, type SourceHealth } from './types.ts';

const REFRESH_AFTER_DAYS = 10;

function args() {
  const argv = process.argv.slice(2);
  const value = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    only: value('only')?.split(',').map((s) => s.trim()).filter(Boolean),
    adapter: value('adapter'),
    data: value('data') ?? 'data',
    maxDetails: Number(value('max-details') ?? 600),
    concurrency: Number(value('concurrency') ?? 12),
    dryRun: argv.includes('--dry-run'),
  };
}

export function loadEmployers(path: string | URL = new URL('../sources/employers.json', import.meta.url)): Employer[] {
  const list: Employer[] = JSON.parse(readFileSync(path, 'utf8')).employers;
  const ids = new Set<string>();
  for (const employer of list) {
    if (ids.has(employer.id)) throw new Error(`employers.json: duplicate id ${employer.id}`);
    ids.add(employer.id);
  }
  return list;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const emptyHealth = (): SourceHealth => ({ status: 'never-run', lastAttempt: null, lastOk: null, open: 0, failures: 0, history: [] });

interface Outcome { employer: Employer; status: string; open: number; opened: number; closed: number; dropped: number; fetched: number; ms: number; copies?: number; error?: string }

async function runEmployer(employer: Employer, deps: { http: Http; store: Store; today: string; now: string; gaz: ReturnType<typeof loadGazetteer>; health: Record<string, SourceHealth>; maxDetails: number; dryRun: boolean }): Promise<Outcome> {
  const started = Date.now();
  const { http, store, today, now, gaz } = deps;
  const health: SourceHealth = { ...emptyHealth(), ...deps.health[employer.id] };
  const outcome: Outcome = { employer, status: 'ok', open: health.open, opened: 0, closed: 0, dropped: 0, fetched: 0, ms: 0 };
  const adapter = adapters[employer.adapter];

  if (employer.adapter === 'link-only' || !adapter) {
    deps.health[employer.id] = { ...emptyHealth(), status: 'link-only' };
    if (!adapter && employer.adapter !== 'link-only') outcome.error = `no adapter named "${employer.adapter}"`;
    outcome.status = 'link-only';
    outcome.open = 0;
    return outcome;
  }

  const previous = store.readState(employer.id);
  const before = new Map((previous?.jobs ?? []).map((job) => [job.sourceId, job]));
  const isKnown = (sourceId: string) => {
    const job = before.get(String(sourceId));
    return !!job && !!job.descHash && !!job.checked && daysBetween(job.checked, today) < REFRESH_AFTER_DAYS;
  };

  try {
    const ctx = { http, employer, params: (employer.params ?? {}) as Record<string, any>, known: isKnown, log: (msg: string) => console.log(`  [${employer.id}] ${msg}`) };
    const result = await adapter.list(ctx);
    if (!result.jobs.length && !result.evidence) throw new ScrapeError('Suspect', 'no postings and nothing to show the source is really empty');
    if (result.reportedTotal !== undefined && Math.abs(result.jobs.length - result.reportedTotal) > Math.max(2, result.reportedTotal * 0.03)) {
      throw new ScrapeError('Suspect', `read ${result.jobs.length} postings but the source reports ${result.reportedTotal}`);
    }

    const current: Job[] = [];
    const descriptions = new Map<string, string>();
    let detailFailures = 0;
    let lastDetailError: unknown;
    let detailBudget = deps.maxDetails;
    const seen = new Set<string>();
    for (let raw of result.jobs) {
      raw = { ...raw, sourceId: String(raw.sourceId) };
      if (seen.has(raw.sourceId)) continue;
      seen.add(raw.sourceId);
      const old = before.get(raw.sourceId);
      let fetched = raw.descriptionHtml !== undefined && !raw.partial;

      // A new posting whose list entry already places it outside the area is not worth reading in full.
      if (!old && !fetched && adapter.detail && raw.locationRaw && !resolvePlace(raw.locationRaw, employer, gaz)) {
        outcome.dropped++;
        continue;
      }

      if (adapter.detail && !fetched && !isKnown(raw.sourceId)) {
        if (detailBudget <= 0) {
          if (!old) continue; // over this run's budget: pick it up next time
        } else {
          detailBudget--;
          try {
            raw = await adapter.detail(ctx, raw);
            fetched = true;
            outcome.fetched++;
          } catch (error) {
            if (error instanceof ScrapeError && (error.kind === 'Blocked' || error.kind === 'RobotsDisallowed')) {
              // Told to stop part-way through: keep what was read, leave the rest for the next run.
              if (!outcome.fetched) throw error;
              detailBudget = 0;
              ctx.log(`stopped reading postings in full after ${outcome.fetched}: ${error.message}`);
              if (!old) continue;
            } else {
              // One posting page failing is not a reason to hide the posting: it is listed from what the
              // list gave, and read in full on a later run.
              detailFailures++;
              lastDetailError = error;
              if (detailFailures > 5 && detailFailures > outcome.fetched) throw error;
            }
          }
        }
      }
      if (!fetched && old) {
        // Detail not re-read: carry the stored text and fields forward so nothing is lost.
        const stored = store.readDesc(employer.id, old.localId);
        raw = {
          ...raw,
          descriptionHtml: raw.descriptionHtml ?? stored ?? undefined,
          // Where the full posting was read earlier, its richer fields stand until the next full read;
          // otherwise a posting would flip between the list's wording and the posting's on alternate runs.
          locationRaw: (adapter.detail && old.placeRaw) || raw.locationRaw || old.placeRaw || undefined,
          typeRaw: (adapter.detail && old.typeRaw) || raw.typeRaw || old.typeRaw,
          salaryRaw: (adapter.detail && old.salaryRaw) || raw.salaryRaw || old.salaryRaw,
          categoryRaw: (adapter.detail && old.catRaw) || raw.categoryRaw || old.catRaw,
          closesAt: raw.closesAt ?? old.closesAt ?? undefined,
          postedAt: raw.postedAt ?? old.postedAt ?? undefined,
          reqId: raw.reqId ?? old.reqId ?? undefined,
        };
      }

      const normalized = normalizeJob(raw, employer, gaz, today);
      if (!normalized) {
        outcome.dropped++;
        continue;
      }
      // A closing date in the past on a posting the employer still lists is a misread or a deadline the
      // employer has let run on; either way it is not a date to show.
      if (normalized.job.closesAt && normalized.job.closesAt < today) normalized.job.closesAt = null;
      normalized.job.checked = fetched ? today : old?.checked ?? today;
      current.push(normalized.job);
      descriptions.set(normalized.job.sourceId, normalized.descHtml);
    }

    // Every posting page failing means the pages have changed or the site is unwell: say so rather than
    // quietly publishing a list of titles.
    if (detailFailures && !outcome.fetched) throw lastDetailError;
    if (detailFailures) ctx.log(`${detailFailures} posting page(s) could not be read; listed from the list alone for now`);

    // Bilingual employers list every job twice. Where a real share of the list is in each language,
    // the French postings are copies of English ones and only the English ones are kept.
    const copies = new Set<string>();
    const frenchCount = current.filter((job) => job.lang === 'fr').length;
    if (current.length >= 4 && frenchCount >= current.length * 0.25 && frenchCount <= current.length * 0.75) {
      for (let i = current.length - 1; i >= 0; i--) {
        if (current[i].lang !== 'fr') continue;
        copies.add(current[i].sourceId);
        descriptions.delete(current[i].sourceId);
        current.splice(i, 1);
      }
      outcome.copies = frenchCount;
    }
    // Copies stored by an earlier run go at once; they were never separate jobs, so they are not "closed".
    const earlier = previous ? previous.jobs.filter((job) => !copies.has(job.sourceId)) : null;

    // A sudden collapse is held for one run in case the source is having a bad moment.
    const previousOpen = (earlier ?? []).filter((job) => !job.miss).length;
    if (previousOpen >= 8 && current.length < previousOpen * 0.4 && health.heldDrop === undefined) {
      health.heldDrop = current.length;
      throw new ScrapeError('Suspect', `postings fell from ${previousOpen} to ${current.length}; keeping the previous list until the next run confirms it`);
    }

    const merged = reconcile(earlier, current);
    outcome.open = merged.jobs.length;
    outcome.opened = merged.opened.length;
    outcome.closed = merged.closed.length;

    if (!deps.dryRun) {
      for (const job of merged.jobs) {
        const html = descriptions.get(job.sourceId);
        if (html) store.writeDesc(employer.id, job.localId, html);
      }
      store.pruneDesc(employer.id, new Set(merged.jobs.map((job) => job.localId)));
      store.writeState({ employerId: employer.id, jobs: merged.jobs });
      const events: JobEvent[] = [
        ...merged.opened.filter((job) => !job.bootstrap).map((job) => ({ type: 'opened' as const, date: today, key: job.key, employerId: employer.id, title: job.title })),
        ...merged.closed.map((job) => ({ type: 'closed' as const, date: today, key: job.key, employerId: employer.id, title: job.title })),
      ];
      store.appendEvents(events);
    }
    deps.health[employer.id] = {
      status: 'ok', lastAttempt: now, lastOk: now, open: merged.jobs.length, failures: 0,
      history: [...health.history, merged.jobs.length].slice(-12),
      ...(outcome.dropped ? { dropped: outcome.dropped } : {}),
    };
  } catch (error) {
    const kind = error instanceof ScrapeError ? error.kind : 'HttpError';
    const message = (error as Error)?.message ?? String(error);
    outcome.status = 'failed';
    outcome.error = `${kind}: ${message}`;
    const next: SourceHealth = { ...health, status: 'failed', lastAttempt: now, failures: health.failures + 1, error: message.slice(0, 300), errorKind: kind };
    if (kind !== 'Suspect') delete next.heldDrop;
    deps.health[employer.id] = next;
  }
  outcome.ms = Date.now() - started;
  return outcome;
}

async function main() {
  const options = args();
  const store = new Store(options.data);
  const http = new Http();
  const gaz = loadGazetteer();
  const today = torontoToday();
  const now = new Date().toISOString().slice(0, 16) + 'Z';
  const health = store.readHealth();

  let employers = loadEmployers().filter((employer) => employer.enabled !== false);
  for (const employer of employers) {
    if (!gaz.byId.has(employer.place)) throw new Error(`employers.json: ${employer.id} has unknown place "${employer.place}"`);
  }
  const all = employers;
  if (options.only) employers = employers.filter((employer) => options.only!.includes(employer.id));
  if (options.adapter) employers = employers.filter((employer) => employer.adapter === options.adapter);
  console.log(`Reading ${employers.length} employer(s) — ${today}`);

  const outcomes: Outcome[] = [];
  // Interleave career systems so workers are not all waiting on the same vendor's queue.
  const byAdapter = new Map<string, Employer[]>();
  for (const employer of employers) byAdapter.set(employer.adapter, [...(byAdapter.get(employer.adapter) ?? []), employer]);
  const queue: Employer[] = [];
  for (let i = 0; queue.length < employers.length; i++) for (const list of byAdapter.values()) if (list[i]) queue.push(list[i]);
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, async () => {
    for (let employer = queue.shift(); employer; employer = queue.shift()) {
      const outcome = await runEmployer(employer, { http, store, today, now, gaz, health, maxDetails: options.maxDetails, dryRun: options.dryRun });
      outcomes.push(outcome);
      if (outcome.status !== 'link-only') {
        const detail = outcome.status === 'ok'
          ? `${outcome.open} open (+${outcome.opened} −${outcome.closed}${outcome.dropped ? `, ${outcome.dropped} out of area` : ''}${outcome.copies ? `, ${outcome.copies} French copies skipped` : ''}${outcome.fetched ? `, ${outcome.fetched} read in full` : ''})`
          : outcome.error;
        console.log(`${outcome.status === 'ok' ? '✓' : '✗'} ${employer.id} [${employer.adapter}] ${detail} ${(outcome.ms / 1000).toFixed(1)}s`);
      }
    }
  }));

  // Forget health entries for employers that are no longer in the registry.
  const known = new Set(all.map((employer) => employer.id));
  for (const id of Object.keys(health)) if (!known.has(id)) delete health[id];

  const collected = outcomes.filter((o) => o.status !== 'link-only');
  const failed = collected.filter((o) => o.status === 'failed');
  const open = Object.values(health).reduce((sum, h) => sum + (h.status === 'link-only' ? 0 : h.open), 0);
  if (!options.dryRun) {
    store.writeHealth(health);
    const before = store.readMeta();
    store.writeMeta({ ...before, lastRun: now, openJobs: open, prevOpenJobs: before.openJobs ?? null, sources: all.length, collected: all.filter((e) => e.adapter !== 'link-only').length, failed: failed.length });
  }
  console.log(`\n${collected.length - failed.length} sources read, ${failed.length} failed, ${outcomes.length - collected.length} link-only · ${open} open postings · ${http.requests} requests`);
  if (failed.length) {
    const kinds = new Map<string, number>();
    for (const o of failed) kinds.set(o.error!.split(':')[0], (kinds.get(o.error!.split(':')[0]) ?? 0) + 1);
    console.log('Failures: ' + [...kinds].map(([kind, count]) => `${kind} ${count}`).join(', '));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
