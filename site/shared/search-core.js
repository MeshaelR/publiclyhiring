// Search over the compact index: decode, parse a query, filter and sort. Pure functions with no DOM,
// so the same code runs in the browser and in the tests.

import { AREAS, CATEGORIES, JOB_TYPES, SECTORS } from './categories.js';
import { distanceKm, normalizeText, slugify, tokenize } from './text.js';

export const INDEX_VERSION = 1;

/** Bits 0–7 are the job types, in JOB_TYPES order. */
export const FLAG = { student: 1 << 8, french: 1 << 9, hybrid: 1 << 10, remote: 1 << 11, hourly: 1 << 12, dateUnknown: 1 << 13, bootstrap: 1 << 14 };

const HOURS_PER_YEAR = 1820;
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

/** Turn the columnar file into plain job objects (plus lookup tables). */
/** `root`: the path the site sits under ('' at the root of a domain), put in front of every posting's address. */
export function decodeIndex(data, root = '') {
  if (!data || data.v !== INDEX_VERSION) throw new Error('unsupported search index');
  const regions = data.regions.map((name, index) => ({ id: data.regionIds[index], name, norm: normalizeText(name) }));
  const places = data.places.map(([id, name, region, lat, lng]) => ({ id, name, region: regions[region], lat, lng, norm: normalizeText(name) }));
  const employers = data.employers.map(([id, name, short, sector]) => ({ id, name, short: short || name, sector: SECTORS[sector], norm: normalizeText(name) }));
  const day = (n) => (n ? addDays(data.base, n) : null);
  const jobs = data.t.map((title, row) => {
    const flags = data.f[row];
    const employer = employers[data.e[row]];
    const place = places[data.p[row]];
    const category = CATEGORIES[data.c[row]];
    const hourly = !!(flags & FLAG.hourly);
    const lo = data.lo[row];
    const hi = data.hi[row];
    const key = data.keys[row] ?? `${slugify(title, 60) || 'job'}-${data.k[row]}`;
    const titleTokens = tokenize(title);
    return {
      row,
      title,
      key: `${employer.id}/${key}`,
      path: `${root}/jobs/${employer.id}/${key}/`,
      employer,
      place,
      category,
      types: JOB_TYPES.filter((_, bit) => flags & (1 << bit)).map((type) => type.id),
      student: !!(flags & FLAG.student),
      french: !!(flags & FLAG.french),
      workMode: flags & FLAG.remote ? 'remote' : flags & FLAG.hybrid ? 'hybrid' : null,
      dateKnown: !(flags & FLAG.dateUnknown),
      bootstrap: !!(flags & FLAG.bootstrap),
      date: day(data.d[row]),
      added: day(data.a[row]),
      closes: day(data.x[row]),
      salary: lo ? { min: lo, max: hi, unit: hourly ? 'hour' : 'year' } : null,
      annualMax: lo ? (hourly ? hi * HOURS_PER_YEAR : hi) : 0,
      titleHay: ' ' + titleTokens.join(' '),
      hay: ' ' + [...titleTokens, ...tokenize(employer.name), ...tokenize(employer.short), ...tokenize(place.name), ...tokenize(category.name)].join(' '),
    };
  });
  const areas = AREAS.map((area) => ({ ...area, regionSet: new Set(regions.filter((region) => area.regions.includes(region.id))) }));
  return { today: data.today, jobs, places, regions, employers, areas };
}

export const PARAMS = ['q', 'where', 'km', 'sector', 'cat', 'type', 'employer', 'min', 'days', 'student', 'french', 'remote', 'pay', 'sort', 'since'];

/** Read a query string into a tidy state object (unknown values are dropped). */
export function parseParams(search) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search);
  const text = (name, max = 80) => (params.get(name) ?? '').trim().slice(0, max);
  const oneOf = (name, allowed) => (allowed.includes(text(name)) ? text(name) : '');
  const number = (name, allowed) => (allowed.includes(Number(text(name))) ? Number(text(name)) : 0);
  return {
    q: text('q'),
    where: text('where'),
    km: number('km', [10, 25, 50, 100]),
    sector: oneOf('sector', ['gov', ...SECTORS.map((sector) => sector.id)]),
    cat: oneOf('cat', CATEGORIES.map((category) => category.id)),
    type: oneOf('type', JOB_TYPES.map((type) => type.id)),
    employer: text('employer', 120),
    min: Math.max(0, Math.min(500000, Math.round(Number(text('min')) || 0))),
    days: number('days', [1, 3, 7, 14]),
    student: text('student') === '1',
    french: text('french') === '1',
    remote: text('remote') === '1',
    pay: text('pay') === '1',
    sort: oneOf('sort', ['closing', 'pay', 'near']),
    since: /^\d{4}-\d{2}-\d{2}$/.test(text('since')) ? text('since') : '',
  };
}

/** The reverse of parseParams: only the filters that are set, in a stable order. */
export function toParams(state) {
  const params = new URLSearchParams();
  for (const name of PARAMS) {
    const value = state[name];
    if (value === true) params.set(name, '1');
    else if (value) params.set(name, String(value));
  }
  return params;
}

/** How many filters are on, not counting keywords, place and sort order (shown on the Filters button). */
export function countFilters(state) {
  return ['sector', 'cat', 'type', 'employer', 'min', 'days', 'student', 'french', 'remote', 'pay', 'since'].filter((name) => state[name]).length;
}

/** Work out what the "where" box means: a town, a region, an area like the GTA, or nothing we know. */
export function resolveWhere(index, where) {
  const norm = normalizeText(where);
  if (!norm) return null;
  const exact = index.places.find((place) => place.norm === norm);
  if (exact) return { kind: 'place', place: exact };
  const area = (index.areas ?? []).find((item) => item.aliases.includes(norm));
  if (area) return { kind: 'area', area };
  const region = index.regions.find((item) => item.norm === norm || item.norm === norm + ' region' || item.norm === norm + ' county');
  if (region) return { kind: 'region', region };
  const starts = index.places.filter((place) => place.norm.startsWith(norm));
  if (starts.length) return { kind: 'place', place: starts[0] };
  const contains = index.places.find((place) => place.norm.includes(norm)) ?? index.regions.find((item) => item.norm.includes(norm));
  if (contains) return contains.region ? { kind: 'place', place: contains } : { kind: 'region', region: contains };
  return { kind: 'unknown' };
}

export function nearestPlace(index, lat, lng) {
  let best = null;
  let bestKm = Infinity;
  for (const place of index.places) {
    const km = distanceKm(lat, lng, place.lat, place.lng);
    if (km < bestKm) {
      best = place;
      bestKm = km;
    }
  }
  return best ? { place: best, km: bestKm } : null;
}

/**
 * Filter and sort. Returns { jobs, where, note } — `where` is what the place box resolved to, and `note`
 * is a short message for the person searching (unknown place, distance ignored, and so on).
 */
export function search(index, state, today = index.today) {
  const where = resolveWhere(index, state.where);
  let note = '';
  let origin = null;
  let placeTest = null;
  if (where?.kind === 'place') {
    origin = where.place;
    placeTest = state.km
      ? (job) => (job.km = distanceKm(origin.lat, origin.lng, job.place.lat, job.place.lng)) <= state.km
      : (job) => job.place === origin;
    if (normalizeText(state.where) !== where.place.norm) note = `Showing ${where.place.name}.`;
  } else if (where?.kind === 'region') {
    placeTest = (job) => job.place.region === where.region;
    if (state.km) note = `${where.region.name} is a whole region, so distance is not applied.`;
  } else if (where?.kind === 'area') {
    placeTest = (job) => where.area.regionSet.has(job.place.region);
    if (state.km) note = `The ${where.area.short} is a whole area, so distance is not applied.`;
  } else if (where?.kind === 'unknown') {
    note = `We don’t know a place called “${state.where}”, so this is everywhere. Try the nearest town.`;
  }

  const tokens = tokenize(state.q).map((token) => ' ' + token);
  const employerNorm = normalizeText(state.employer);
  const employers = employerNorm ? index.employers.filter((employer) => employer.norm === employerNorm) : [];
  const employerSet = employerNorm ? new Set(employers.length ? employers : index.employers.filter((employer) => employer.norm.includes(employerNorm))) : null;
  const typeIds = state.type ? [state.type] : null;
  const postedFrom = state.days ? addDays(today, -state.days) : '';

  const jobs = [];
  for (const job of index.jobs) {
    job.km = undefined;
    if (placeTest && !placeTest(job)) continue;
    if (state.sector === 'gov' ? !job.employer.sector.gov : state.sector && job.employer.sector.id !== state.sector) continue;
    if (state.cat && job.category.id !== state.cat) continue;
    if (typeIds && !job.types.includes(typeIds[0]) && !(typeIds[0] === 'student' && job.student)) continue;
    if (employerSet && !employerSet.has(job.employer)) continue;
    if (state.min && job.annualMax < state.min) continue;
    if (state.pay && !job.salary) continue;
    if (state.student && !job.student) continue;
    if (state.french && !job.french) continue;
    if (state.remote && !job.workMode) continue;
    if (postedFrom && !(job.dateKnown && job.date >= postedFrom)) continue;
    if (state.since && !(job.added >= state.since && !job.bootstrap)) continue;
    if (tokens.length) {
      let inTitle = 0;
      let all = true;
      for (const token of tokens) {
        if (job.titleHay.includes(token)) inTitle++;
        else if (!job.hay.includes(token)) {
          all = false;
          break;
        }
      }
      if (!all) continue;
      job.rank = inTitle === tokens.length ? 2 : inTitle ? 1 : 0;
    } else job.rank = 0;
    jobs.push(job);
  }

  const newest = (a, b) => Number(b.dateKnown) - Number(a.dateKnown) || (b.date < a.date ? -1 : b.date > a.date ? 1 : 0) || a.row - b.row;
  if (state.sort === 'closing') jobs.sort((a, b) => (a.closes ?? '9999').localeCompare(b.closes ?? '9999') || newest(a, b));
  else if (state.sort === 'pay') jobs.sort((a, b) => b.annualMax - a.annualMax || newest(a, b));
  else if (state.sort === 'near' && origin) {
    for (const job of jobs) if (job.km === undefined) job.km = distanceKm(origin.lat, origin.lng, job.place.lat, job.place.lng);
    jobs.sort((a, b) => a.km - b.km || newest(a, b));
  } else jobs.sort((a, b) => b.rank - a.rank || newest(a, b));
  if (state.sort === 'near' && !origin && !note) note = 'Enter a town to sort by distance.';

  return { jobs, where, note };
}

/** A short human label for a search, used for saved searches and the page heading. */
export function describe(state) {
  const parts = [];
  if (state.q) parts.push(`“${state.q}”`);
  if (state.cat) parts.push(CATEGORIES.find((category) => category.id === state.cat)?.name);
  if (state.sector) parts.push(state.sector === 'gov' ? 'Government only' : SECTORS.find((sector) => sector.id === state.sector)?.short);
  if (state.type) parts.push(JOB_TYPES.find((type) => type.id === state.type)?.name);
  if (state.employer) parts.push(state.employer);
  if (state.student) parts.push('Student / co-op');
  if (state.french) parts.push('Bilingual');
  if (state.remote) parts.push('Remote or hybrid');
  if (state.min) parts.push(`$${Math.round(state.min / 1000)}k+`);
  if (state.days) parts.push(state.days === 1 ? 'since yesterday' : `last ${state.days} days`);
  let label = parts.filter(Boolean).join(', ') || 'All jobs';
  if (state.where) label += ` ${state.km ? `within ${state.km} km of` : 'in'} ${state.where}`;
  return label;
}

/** The card shape that shared/card.js draws, for a decoded job. */
export function cardFor(job, today) {
  return {
    path: job.path, title: job.title, org: job.employer.short, place: job.place.name, salary: job.salary, types: job.types,
    workMode: job.workMode, french: job.french, date: job.date, dateKnown: job.dateKnown, closes: job.closes,
    isNew: job.dateKnown && job.date >= addDays(today, -3),
    closingSoon: !!job.closes && job.closes <= addDays(today, 7),
    saveKey: job.key,
  };
}
