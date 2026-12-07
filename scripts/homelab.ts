// Runs Publicly Hiring on your own machine: serves the site and re-reads the career sites on a schedule.
// This is the whole update workflow (collect → check → build → check → publish) in one long-running process,
// for a home server or any always-on computer. The Docker setup (Dockerfile, docker-compose.yml) runs this.
//
//   node scripts/homelab.ts
//
// Settings, from the environment (or a .env file next to docker-compose.yml):
//   PORT          port to serve on (default 4173)
//   SITE_URL      the address you open it at, e.g. http://192.168.1.20:4173 — used in feeds, calendar files
//                 and share links (default http://localhost:PORT)
//   UPDATE_HOURS  hours between collections (default 6, about four a day; 0 = never collect, only serve)
//   COLLECT_ARGS  extra options for the collector, e.g. "--only city-of-brampton,lcbo"

import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSiteServer } from './preview.ts';

// Everything below is relative to the project folder, wherever this was started from.
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));

const port = Number(process.env.PORT || 4173);
const siteUrl = (process.env.SITE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const hours = Number(process.env.UPDATE_HOURS ?? 6);
const collectArgs = (process.env.COLLECT_ARGS ?? '').split(/\s+/).filter(Boolean);

const dataDir = resolve('data');
const siteDir = resolve('dist');
const work = resolve('.homelab');
const nextDir = join(work, 'next');
const oldDir = join(work, 'old');
const previous = join(work, 'previous');

/** A collection that hangs this long is stopped; the site keeps its last good data. */
const COLLECT_TIMEOUT_MS = 3 * 60 * 60 * 1000;

const log = (message: string) => console.log(`${new Date().toISOString().slice(0, 19).replace('T', ' ')}  ${message}`);

interface Meta { lastRun?: string; openJobs?: number; failed?: number; collected?: number; sources?: number }
const readMeta = (): Meta => {
  try {
    return JSON.parse(readFileSync(join(dataDir, 'meta.json'), 'utf8'));
  } catch {
    return {};
  }
};
/** Sources whose last attempt failed (from health.json, which covers every source, not only the last run's). */
const failingSources = (): number => {
  try {
    const health: Record<string, { status: string }> = JSON.parse(readFileSync(join(dataDir, 'health.json'), 'utf8'));
    return Object.values(health).filter((entry) => entry.status === 'failed').length;
  } catch {
    return 0;
  }
};
/** meta.json writes times as "2026-12-07T17:31Z". */
const lastRunTime = (meta: Meta) => (meta.lastRun ? Date.parse(meta.lastRun) : NaN);

const state = {
  busy: '' as '' | 'collecting' | 'building',
  nextRun: null as Date | null,
  lastError: '' as string,
  builtAt: null as Date | null,
};

function run(script: string, args: string[], timeoutMs = 0): Promise<number> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: 'inherit', env: { ...process.env, SITE_URL: siteUrl } });
    const timer = timeoutMs ? setTimeout(() => { log(`${script} took too long; stopping it`); child.kill('SIGTERM'); }, timeoutMs) : null;
    child.on('exit', (code, signal) => {
      if (timer) clearTimeout(timer);
      done(code ?? (signal ? 1 : 0));
    });
    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      log(`could not start ${script}: ${error.message}`);
      done(1);
    });
  });
}

/** The collected postings as they are now, so a run that goes wrong can be undone. Texts (desc/) only ever grow, so they are left alone. */
function saveData() {
  rmSync(previous, { recursive: true, force: true });
  mkdirSync(previous, { recursive: true });
  for (const name of ['state', 'events', 'meta.json', 'health.json']) {
    const from = join(dataDir, name);
    if (existsSync(from)) cpSync(from, join(previous, name), { recursive: true });
  }
}

function restoreData() {
  for (const name of ['state', 'events', 'meta.json', 'health.json']) {
    const saved = join(previous, name);
    rmSync(join(dataDir, name), { recursive: true, force: true });
    if (existsSync(saved)) cpSync(saved, join(dataDir, name), { recursive: true });
  }
}

/** Builds into a side folder, checks it, then puts it in place, so visitors never see a half-written site. */
async function build(): Promise<boolean> {
  state.busy = 'building';
  try {
    mkdirSync(work, { recursive: true });
    if ((await run('site/build.ts', ['--out', nextDir])) !== 0) throw new Error('the site build failed');
    if ((await run('scripts/verify-dist.ts', ['--dir', nextDir])) !== 0) throw new Error('the built site failed its checks');
    rmSync(oldDir, { recursive: true, force: true });
    try {
      if (existsSync(siteDir)) renameSync(siteDir, oldDir);
      renameSync(nextDir, siteDir);
    } catch {
      // Some systems (Windows with a file open) refuse to rename a folder in use: copy instead.
      rmSync(siteDir, { recursive: true, force: true });
      cpSync(nextDir, siteDir, { recursive: true });
      rmSync(nextDir, { recursive: true, force: true });
    }
    rmSync(oldDir, { recursive: true, force: true });
    state.builtAt = new Date();
    log(`site updated: ${readMeta().openJobs ?? 0} open postings, served at ${siteUrl}/`);
    return true;
  } catch (error) {
    state.lastError = (error as Error).message;
    log(`${state.lastError}; still serving the previous version`);
    return false;
  } finally {
    state.busy = '';
  }
}

async function collect(): Promise<void> {
  state.busy = 'collecting';
  log('collecting postings from the career sites…');
  const hadData = existsSync(join(dataDir, 'meta.json'));
  if (hadData) saveData();
  const code = await run('scraper/run.ts', collectArgs, COLLECT_TIMEOUT_MS);
  const sound = code === 0 && (await run('scripts/gate.ts', [])) === 0;
  if (!sound) {
    state.lastError = code === 0 ? 'the last collection looked wrong and was undone' : 'the last collection failed';
    log(`${state.lastError}; keeping the previous postings`);
    if (hadData) restoreData();
    state.busy = '';
    return;
  }
  state.lastError = '';
  await build();
}

function schedule() {
  if (!(hours > 0)) {
    state.nextRun = null;
    log('UPDATE_HOURS is 0: serving the saved postings without collecting');
    return;
  }
  const every = hours * 60 * 60 * 1000;
  const last = lastRunTime(readMeta());
  // Due now (or never collected): start a minute after launch, so the site is up first.
  const wait = Number.isFinite(last) ? Math.max(60_000, last + every - Date.now()) : 60_000;
  state.nextRun = new Date(Date.now() + wait);
  log(`next collection ${state.nextRun.toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' })} (Toronto time)`);
  setTimeout(async () => {
    state.nextRun = null;
    await collect();
    schedule();
  }, wait);
}

/** A small JSON answer for home-server dashboards (e.g. Homepage's "customapi" widget) and health checks. */
function status(path: string, response: import('node:http').ServerResponse): boolean {
  if (path !== '/status.json') return false;
  const meta = readMeta();
  const last = lastRunTime(meta);
  response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({
    openJobs: meta.openJobs ?? 0,
    sources: meta.collected ?? 0,
    failedSources: failingSources(),
    lastUpdate: Number.isFinite(last) ? new Date(last).toISOString() : null,
    nextUpdate: state.nextRun?.toISOString() ?? null,
    activity: state.busy || 'idle',
    problem: state.lastError || null,
  }, null, 2));
  return true;
}

async function main() {
  log(`Publicly Hiring — serving on port ${port} as ${siteUrl}/`);
  const server = createSiteServer({ root: siteDir, extra: status });
  await new Promise<void>((ready) => server.listen(port, '0.0.0.0', ready));
  const stop = () => { log('stopping'); server.close(); process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);

  if (existsSync(join(dataDir, 'meta.json'))) {
    // Always rebuild at start: the address (SITE_URL) or the code may have changed since the last build.
    await build();
  } else if (hours > 0) {
    log('no postings saved yet: the first collection starts now (about half an hour)');
    await collect();
  } else {
    log('no postings saved yet and UPDATE_HOURS is 0: nothing to show');
  }
  schedule();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
