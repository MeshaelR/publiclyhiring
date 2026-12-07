// Builds the compact search index the browser downloads once per update (see shared/search-core.js for the reader).

import type { Model } from './model.ts';
import { CATEGORIES, JOB_TYPES, SECTORS } from './shared/categories.js';
import { FLAG, INDEX_VERSION } from './shared/search-core.js';
import { daysBetween, slugify } from './shared/text.js';

/** Dates are stored as whole days after this day. */
const dayNumber = (base: string, date: string | null | undefined) => (date ? daysBetween(base, date) : 0);

export function buildSearchIndex(model: Model): string {
  const base = '2026-01-01';
  const usedPlaces = model.gaz.places.filter((place) => model.byPlace.has(place.id));
  const placeIndex = new Map(usedPlaces.map((place, index) => [place.id, index]));
  const regionIndex = new Map(model.regions.map((region, index) => [region.id, index]));
  const usedEmployers = model.employers.filter((employer) => model.byEmployer.has(employer.id));
  const employerIndex = new Map(usedEmployers.map((employer, index) => [employer.id, index]));
  const categoryIndex = new Map(CATEGORIES.map((category: { id: string }, index: number) => [category.id, index]));
  const sectorIndex = new Map(SECTORS.map((sector: { id: string }, index: number) => [sector.id, index]));
  const typeBit = new Map(JOB_TYPES.map((type: { id: string }, index: number) => [type.id, 1 << index]));

  const columns = {
    t: [] as string[], k: [] as string[], e: [] as number[], p: [] as number[], c: [] as number[], f: [] as number[],
    d: [] as number[], a: [] as number[], x: [] as number[], lo: [] as number[], hi: [] as number[],
  };
  const keys: Record<number, string> = {};

  model.jobs.forEach((job, row) => {
    let flags = 0;
    for (const type of job.types) flags |= typeBit.get(type) ?? 0;
    if (job.student) flags |= FLAG.student;
    if (job.french) flags |= FLAG.french;
    if (job.workMode === 'hybrid') flags |= FLAG.hybrid;
    if (job.workMode === 'remote') flags |= FLAG.remote;
    if (job.salary?.unit === 'hour') flags |= FLAG.hourly;
    if (!job.dateKnown) flags |= FLAG.dateUnknown;
    if (job.bootstrap) flags |= FLAG.bootstrap;
    columns.t.push(job.title);
    columns.k.push(job.localId);
    // The page key is normally "<slug of title>-<id>"; keep the exceptions (kept from an earlier title).
    if (job.key !== `${slugify(job.title, 60) || 'job'}-${job.localId}`) keys[row] = job.key;
    columns.e.push(employerIndex.get(job.employerId)!);
    columns.p.push(placeIndex.get(job.placeId)!);
    columns.c.push(categoryIndex.get(job.category) ?? CATEGORIES.length - 1);
    columns.f.push(flags);
    columns.d.push(dayNumber(base, job.date));
    columns.a.push(dayNumber(base, job.firstSeen));
    columns.x.push(dayNumber(base, job.closesAt));
    columns.lo.push(job.salary ? job.salary.min : 0);
    columns.hi.push(job.salary ? job.salary.max : 0);
  });

  return JSON.stringify({
    v: INDEX_VERSION,
    base,
    today: model.today,
    regions: model.regions.map((region) => region.name),
    regionIds: model.regions.map((region) => region.id),
    places: usedPlaces.map((place) => [place.id, place.name, regionIndex.get(place.region) ?? 0, Math.round(place.lat * 1000) / 1000, Math.round(place.lng * 1000) / 1000]),
    employers: usedEmployers.map((employer) => [employer.id, employer.name, employer.short ?? 0, sectorIndex.get(employer.sector) ?? 0]),
    keys,
    ...columns,
  });
}
