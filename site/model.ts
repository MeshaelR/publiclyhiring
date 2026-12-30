// Loads the registry and the collected data and shapes them for the templates.

import { AREAS, CATEGORIES, JOB_TYPES, SECTORS } from './shared/categories.js';
import { distanceKm } from './shared/text.js';
import { torontoToday } from '../scraper/normalize/dates.ts';
import { loadGazetteer, type Gazetteer, type Place } from '../scraper/normalize/place.ts';
import { loadEmployers } from '../scraper/run.ts';
import { Store } from '../scraper/store.ts';
import type { Employer, Job, SourceHealth } from '../scraper/types.ts';

export interface SiteJob extends Job {
  employer: Employer;
  place: Place;
  /** Site path of the posting page. */
  path: string;
  /** Date shown as "posted": the employer's date when known, else the day we first saw it. */
  date: string;
  /** False when the only date we have is the day this source was first read. */
  dateKnown: boolean;
  isNew: boolean;
  closingSoon: boolean;
}

export interface Named { id: string; name: string }
export interface Area extends Named { short: string; regions: string[] }
export interface DayActivity { date: string; opened: number; closed: number; ran: boolean }
export interface SectorInfo extends Named { short: string; gov: boolean }

/** Whose project this is: the header, footer and structured data point back to the owner's own site. */
export const OWNER = { name: 'Mesh Rahman', url: 'https://meshrahman.com', story: 'https://meshrahman.com/essays/why-i-built-public-jobs/' } as const;

export interface Model {
  siteUrl: string;
  siteName: string;
  owner: typeof OWNER;
  /** Where corrections and employer requests go (a contact page or a mailto: link). */
  contactUrl: string;
  today: string;
  /** Time of the last collection run (UTC, minute precision), or null. */
  lastRun: string | null;
  jobs: SiteJob[];
  employers: Employer[];
  employerById: Map<string, Employer>;
  byEmployer: Map<string, SiteJob[]>;
  byPlace: Map<string, SiteJob[]>;
  byRegion: Map<string, SiteJob[]>;
  /** Areas made of several regions (the GTA), with their postings. */
  areas: Area[];
  byArea: Map<string, SiteJob[]>;
  /** Postings opened and closed each day over the last few weeks, oldest first. */
  activity: DayActivity[];
  byCategory: Map<string, SiteJob[]>;
  bySector: Map<string, SiteJob[]>;
  gaz: Gazetteer;
  regions: Named[];
  categories: Named[];
  sectors: SectorInfo[];
  jobTypes: Named[];
  health: Record<string, SourceHealth>;
  readDesc: (job: SiteJob) => string;
}

export const NEW_DAYS = 3;
export const CLOSING_SOON_DAYS = 7;
export const ACTIVITY_DAYS = 30;

const addDays = (date: string, days: number) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

function group<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(item);
    else out.set(k, [item]);
  }
  return out;
}

export function loadModel(options: { dataDir: string; siteUrl: string; today?: string; contactUrl?: string }): Model {
  const store = new Store(options.dataDir);
  const gaz = loadGazetteer();
  const today = options.today ?? torontoToday();
  const employers = loadEmployers().filter((employer) => employer.enabled !== false).sort((a, b) => a.name.localeCompare(b.name));
  const employerById = new Map(employers.map((employer) => [employer.id, employer]));
  const states = store.readAllStates();
  const soon = addDays(today, CLOSING_SOON_DAYS);
  const fresh = addDays(today, -NEW_DAYS);

  const jobs: SiteJob[] = [];
  for (const [employerId, state] of states) {
    const employer = employerById.get(employerId);
    if (!employer || employer.adapter === 'link-only') continue;
    const seen = new Set<string>();
    for (const job of state.jobs) {
      if (job.closesAt && job.closesAt < today) continue; // past its closing date
      const place = gaz.byId.get(job.placeId);
      if (!place) continue;
      // The same posting listed twice under different ids: show it once.
      const twin = `${job.title}|${job.placeId}|${job.descHash ?? job.sourceId}`;
      if (seen.has(twin)) continue;
      seen.add(twin);
      const dateKnown = !!job.postedAt || !job.bootstrap;
      jobs.push({
        ...job,
        employer,
        place,
        path: `/jobs/${employerId}/${job.key}/`,
        date: job.postedAt ?? job.firstSeen,
        dateKnown,
        isNew: dateKnown && (job.postedAt ?? job.firstSeen) >= fresh,
        closingSoon: !!job.closesAt && job.closesAt <= soon,
      });
    }
  }
  jobs.sort((a, b) => Number(b.dateKnown) - Number(a.dateKnown) || b.date.localeCompare(a.date) || a.title.localeCompare(b.title) || a.path.localeCompare(b.path));

  const areas: Area[] = AREAS.map((area: Area) => ({ id: area.id, name: area.name, short: area.short, regions: area.regions }));
  const byArea = new Map(areas.map((area) => [area.id, jobs.filter((job) => area.regions.includes(job.place.region))]));
  const events = store.readDailyEvents(addDays(today, -ACTIVITY_DAYS + 1));
  const activity: DayActivity[] = [];
  for (let i = ACTIVITY_DAYS - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const day = events.get(date);
    activity.push({ date, opened: day?.opened ?? 0, closed: day?.closed ?? 0, ran: !!day });
  }
  // Leading days before the first run are not part of the record.
  while (activity.length && !activity[0].ran) activity.shift();

  return {
    siteUrl: options.siteUrl.replace(/\/$/, ''),
    siteName: 'Public Jobs',
    owner: OWNER,
    contactUrl: options.contactUrl ?? `${OWNER.url}/contact/`,
    today,
    lastRun: store.readMeta().lastRun ?? null,
    jobs,
    employers,
    employerById,
    byEmployer: group(jobs, (job) => job.employerId),
    byPlace: group(jobs, (job) => job.placeId),
    byRegion: group(jobs, (job) => job.place.region),
    areas,
    byArea,
    activity,
    byCategory: group(jobs, (job) => job.category),
    bySector: group(jobs, (job) => job.employer.sector),
    gaz,
    regions: gaz.regions,
    categories: CATEGORIES,
    sectors: SECTORS,
    jobTypes: JOB_TYPES,
    health: store.readHealth(),
    readDesc: (job) => store.readDesc(job.employerId, job.localId) ?? '',
  };
}

/** Other postings worth showing beside this one: same kind of work, as close by as possible. */
export function similarJobs(model: Model, job: SiteJob, limit = 5): SiteJob[] {
  const pool = (model.byCategory.get(job.category) ?? []).filter((other) => other !== job && other.employerId !== job.employerId);
  return pool
    .map((other) => ({ other, km: other.placeId === job.placeId ? 0 : distanceKm(job.place.lat, job.place.lng, other.place.lat, other.place.lng) }))
    .sort((a, b) => a.km - b.km || b.other.date.localeCompare(a.other.date) || a.other.path.localeCompare(b.other.path))
    .slice(0, limit)
    .map((entry) => entry.other);
}

/** Places within `km` of a place, nearest first (excluding itself). */
export function nearbyPlaces(model: Model, place: Place, km: number): Place[] {
  return model.gaz.places
    .filter((other) => other.id !== place.id && model.byPlace.has(other.id))
    .map((other) => ({ other, d: distanceKm(place.lat, place.lng, other.lat, other.lng) }))
    .filter((entry) => entry.d <= km)
    .sort((a, b) => a.d - b.d)
    .map((entry) => entry.other);
}
