// Merges what a source lists now with what was stored: keeps URLs and first-seen dates stable,
// spots new postings, and closes postings that have been missing for two successful reads in a row.

import type { Job } from './types.ts';

export const MISSES_BEFORE_CLOSED = 2;

export interface Reconciled { jobs: Job[]; opened: Job[]; closed: Job[] }

/** `previous` is null on the very first successful read of a source. */
export function reconcile(previous: Job[] | null, current: Job[]): Reconciled {
  const before = new Map((previous ?? []).map((job) => [job.sourceId, job]));
  const seen = new Set<string>();
  const usedKeys = new Set<string>();
  const jobs: Job[] = [];
  const opened: Job[] = [];
  const closed: Job[] = [];

  for (const job of current) {
    if (seen.has(job.sourceId)) continue; // the source listed it twice
    seen.add(job.sourceId);
    const old = before.get(job.sourceId);
    const merged: Job = old
      ? { ...job, key: old.key, slug: old.slug, localId: old.localId, firstSeen: old.firstSeen, checked: job.checked ?? old.checked }
      : { ...job };
    if (old?.bootstrap) merged.bootstrap = true;
    if (!old && previous === null) merged.bootstrap = true; // first read: everything is "new" to us, not to the world
    delete merged.miss;
    if (!old) opened.push(merged);
    jobs.push(merged);
  }

  for (const old of previous ?? []) {
    if (seen.has(old.sourceId)) continue;
    const miss = (old.miss ?? 0) + 1;
    if (miss >= MISSES_BEFORE_CLOSED) closed.push(old);
    else jobs.push({ ...old, miss });
  }

  // Two postings must never share a URL.
  for (const job of jobs.sort((a, b) => (a.firstSeen + a.sourceId).localeCompare(b.firstSeen + b.sourceId))) {
    let key = job.key;
    for (let n = 2; usedKeys.has(key); n++) key = `${job.key}-${n}`;
    job.key = key;
    usedKeys.add(key);
  }
  jobs.sort((a, b) => a.key.localeCompare(b.key));
  return { jobs, opened, closed };
}
