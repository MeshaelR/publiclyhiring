// Safety check between collecting and publishing: refuses a run that looks broken, so the site keeps its
// last good data instead. Also writes the list of sources that keep failing (for the GitHub issue).
//   node scripts/gate.ts [--data data] [--report health.md]

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** More than this share of sources failing in one run means the problem is ours (network, code), not theirs. */
export const MAX_FAILED_SHARE = 0.25;
/** A fall to below this share of the previous total in one run is not believable. */
export const MIN_KEPT_SHARE = 0.6;
/** A source is reported once it has failed this many runs in a row (about a day). */
export const REPORT_AFTER_FAILURES = 4;

export interface Meta { openJobs?: number; prevOpenJobs?: number | null; collected?: number }
export interface Health { status: string; failures: number; error?: string; lastOk: string | null; open: number }

export function checkRun(meta: Meta, health: Record<string, Health>): string[] {
  const problems: string[] = [];
  const read = Object.values(health).filter((entry) => entry.status === 'ok' || entry.status === 'failed');
  const failed = read.filter((entry) => entry.status === 'failed');
  if (!read.length) problems.push('no sources were read');
  else if (failed.length / read.length > MAX_FAILED_SHARE) problems.push(`${failed.length} of ${read.length} sources failed (limit ${MAX_FAILED_SHARE * 100}%)`);
  const before = meta.prevOpenJobs ?? 0;
  const now = meta.openJobs ?? 0;
  if (before >= 200 && now < before * MIN_KEPT_SHARE) problems.push(`open postings fell from ${before} to ${now} in one run`);
  return problems;
}

/** Markdown for the "sources that keep failing" issue; empty when there is nothing to report. */
export function failingReport(health: Record<string, Health>): string {
  const rows = Object.entries(health)
    .filter(([, entry]) => entry.status === 'failed' && entry.failures >= REPORT_AFTER_FAILURES)
    .sort((a, b) => b[1].failures - a[1].failures || a[0].localeCompare(b[0]));
  if (!rows.length) return '';
  return (
    `These sources have failed ${REPORT_AFTER_FAILURES} or more runs in a row. The site keeps showing their last good list. ` +
    'Usual causes: the employer changed career systems or page layout (update `sources/employers.json`), or the site now refuses automated requests (set `"adapter": "link-only"` with a note).\n\n' +
    '| Source | Failed runs | Last read | Error |\n|---|---|---|---|\n' +
    rows.map(([id, entry]) => `| \`${id}\` | ${entry.failures} | ${entry.lastOk ?? 'never'} | ${(entry.error ?? '').replace(/\|/g, '/').slice(0, 160)} |`).join('\n') +
    '\n'
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const option = (name: string, fallback: string) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback);
  const dataDir = resolve(option('data', 'data'));
  const read = (name: string) => (existsSync(join(dataDir, name)) ? JSON.parse(readFileSync(join(dataDir, name), 'utf8')) : {});
  const meta: Meta = read('meta.json');
  const health: Record<string, Health> = read('health.json');
  const reportPath = option('report', '');
  if (reportPath) writeFileSync(reportPath, failingReport(health));
  const problems = checkRun(meta, health);
  if (problems.length) {
    console.error('This run does not look right, so nothing will be published:\n' + problems.map((problem) => '  - ' + problem).join('\n'));
    process.exit(1);
  }
  const failed = Object.values(health).filter((entry) => entry.status === 'failed').length;
  console.log(`Run looks sound: ${meta.openJobs ?? 0} open postings (was ${meta.prevOpenJobs ?? 'unknown'}), ${failed} source(s) failed.`);
}
