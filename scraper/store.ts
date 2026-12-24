// Reads and writes the data directory (kept on the repository's `data` branch):
//
//   state/<employer>.json        open postings, metadata only, stable order
//   desc/<employer>/<id>.html    sanitised posting text
//   events/YYYY/MM/DD.ndjson     postings opened and closed, one JSON object per line
//   health.json                  per-source status

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { EmployerState, Job, SourceHealth } from './types.ts';

const JOB_FIELDS: (keyof Job)[] = [
  'key', 'employerId', 'sourceId', 'localId', 'slug', 'url', 'title', 'titleRaw', 'placeId', 'placeRaw', 'workMode', 'types',
  'student', 'french', 'salary', 'category', 'reqId', 'postedAt', 'firstSeen', 'closesAt', 'excerpt', 'descHash', 'descLen',
  'typeRaw', 'salaryRaw', 'catRaw', 'checked', 'bootstrap', 'miss',
];

/** Same fields in the same order every time, so unchanged postings produce no diff. */
function ordered(job: Job): Job {
  const out: Record<string, unknown> = {};
  for (const field of JOB_FIELDS) if (job[field] !== undefined) out[field] = job[field];
  return out as unknown as Job;
}

export interface JobEvent { type: 'opened' | 'closed'; date: string; key: string; employerId: string; title: string }

export class Store {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = dir;
  }

  private write(path: string, content: string): boolean {
    if (existsSync(path) && readFileSync(path, 'utf8') === content) return false;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return true;
  }

  readState(employerId: string): EmployerState | null {
    const path = join(this.dir, 'state', `${employerId}.json`);
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  }

  writeState(state: EmployerState): boolean {
    const jobs = [...state.jobs].sort((a, b) => a.key.localeCompare(b.key)).map((job) => JSON.stringify(ordered(job)));
    const content = `{"employerId":${JSON.stringify(state.employerId)},"jobs":[${jobs.length ? '\n' + jobs.join(',\n') + '\n' : ''}]}\n`;
    return this.write(join(this.dir, 'state', `${state.employerId}.json`), content);
  }

  /** Postings opened and closed on each day from `from` (YYYY-MM-DD) onwards, read from the event log. */
  readDailyEvents(from: string): Map<string, { opened: number; closed: number }> {
    const out = new Map<string, { opened: number; closed: number }>();
    const root = join(this.dir, 'events');
    if (!existsSync(root)) return out;
    for (const year of readdirSync(root).sort()) {
      for (const month of readdirSync(join(root, year)).sort()) {
        for (const file of readdirSync(join(root, year, month)).sort()) {
          const date = `${year}-${month}-${file.slice(0, 2)}`;
          if (!file.endsWith('.ndjson') || date < from) continue;
          const day = { opened: 0, closed: 0 };
          for (const line of readFileSync(join(root, year, month, file), 'utf8').split('\n')) {
            if (line.includes('"type":"opened"')) day.opened++;
            else if (line.includes('"type":"closed"')) day.closed++;
          }
          out.set(date, day);
        }
      }
    }
    return out;
  }

  /** Every stored state, keyed by employer id. */
  readAllStates(): Map<string, EmployerState> {
    const out = new Map<string, EmployerState>();
    const dir = join(this.dir, 'state');
    if (!existsSync(dir)) return out;
    for (const file of readdirSync(dir).sort()) {
      if (file.endsWith('.json')) out.set(file.slice(0, -5), JSON.parse(readFileSync(join(dir, file), 'utf8')));
    }
    return out;
  }

  private descPath(employerId: string, localId: string) {
    return join(this.dir, 'desc', employerId, `${localId}.html`);
  }
  readDesc(employerId: string, localId: string): string | null {
    const path = this.descPath(employerId, localId);
    return existsSync(path) ? readFileSync(path, 'utf8') : null;
  }
  writeDesc(employerId: string, localId: string, html: string): boolean {
    return this.write(this.descPath(employerId, localId), html.endsWith('\n') ? html : html + '\n');
  }
  removeDesc(employerId: string, localId: string): void {
    rmSync(this.descPath(employerId, localId), { force: true });
  }
  /** Delete description files that no longer belong to an open posting. */
  pruneDesc(employerId: string, keep: Set<string>): void {
    const dir = join(this.dir, 'desc', employerId);
    if (!existsSync(dir)) return;
    for (const file of readdirSync(dir)) if (!keep.has(file.replace(/\.html$/, ''))) rmSync(join(dir, file), { force: true });
  }

  readHealth(): Record<string, SourceHealth> {
    const path = join(this.dir, 'health.json');
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  }
  writeHealth(health: Record<string, SourceHealth>): void {
    const sorted = Object.fromEntries(Object.entries(health).sort((a, b) => a[0].localeCompare(b[0])));
    this.write(join(this.dir, 'health.json'), '{\n' + Object.entries(sorted).map(([id, h]) => `${JSON.stringify(id)}:${JSON.stringify(h)}`).join(',\n') + '\n}\n');
  }

  readMeta(): Record<string, any> {
    const path = join(this.dir, 'meta.json');
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  }
  writeMeta(meta: Record<string, unknown>): void {
    this.write(join(this.dir, 'meta.json'), JSON.stringify(meta, null, 1) + '\n');
  }

  appendEvents(events: JobEvent[]): void {
    if (!events.length) return;
    const [year, month, day] = events[0].date.split('-');
    const path = join(this.dir, 'events', year, month, `${day}.ndjson`);
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, events.map((event) => JSON.stringify(event)).join('\n') + '\n');
  }
}
