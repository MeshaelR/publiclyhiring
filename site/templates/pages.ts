// Every page except the single-posting page (see job.ts).

import { html, jsonLd, raw, type Safe } from '../html.ts';
import { CLOSING_SOON_DAYS, nearbyPlaces, type Model, type SiteJob } from '../model.ts';
import type { Place } from '../../scraper/normalize/place.ts';
import type { Employer } from '../../scraper/types.ts';
import { breadcrumbs, cards, compactList, hostOf, linkGrid, num, plural, torontoDateTime, type Crumb, type LinkCount } from './components.ts';
import { activityChart, payBlock, placeMap } from './charts.ts';
import { page, type PageMeta, type Shell } from './layout.ts';

export interface Built { path: string; html: string; indexable: boolean; lastmod?: string; feed?: { path: string; title: string; jobs: SiteJob[] } }

const HUB_LIMIT = 50;
/** A place page is worth a search-result slot once it has this many postings. */
export const MIN_PLACE_JOBS = 3;
/** "<Category> jobs in <Place>" pages exist only where there is real choice. */
export const MIN_COMBO_JOBS = 5;
export const MIN_COMBO_EMPLOYERS = 2;

const q = (params: Record<string, string>) => '/jobs/?' + new URLSearchParams(params).toString();
const employersIn = (jobs: SiteJob[]) => new Set(jobs.map((job) => job.employerId)).size;
const newest = (jobs: SiteJob[]) => jobs.reduce((max, job) => (job.firstSeen > max ? job.firstSeen : max), '');
const sectorName = (model: Model, id: string) => model.sectors.find((sector) => sector.id === id)?.name ?? id;
const categoryName = (model: Model, id: string) => model.categories.find((category) => category.id === id)?.name ?? id;
const regionName = (model: Model, id: string) => model.regions.find((region) => region.id === id)?.name ?? id;

function topCounts(jobs: SiteJob[], key: (job: SiteJob) => string, limit: number): [string, number][] {
  const counts = new Map<string, number>();
  for (const job of jobs) counts.set(key(job), (counts.get(key(job)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
}

export function placeOptions(model: Model): Safe {
  const places = model.gaz.places.filter((place) => model.byPlace.has(place.id)).sort((a, b) => a.name.localeCompare(b.name));
  return html`<datalist id="places">${model.areas.map((area) => html`<option value="${area.short}" label="${area.name}">`)}${places.map((place) => html`<option value="${place.name}">`)}${model.regions
    .filter((region) => model.byRegion.has(region.id) && !model.gaz.byName.has(region.name.toLowerCase()))
    .map((region) => html`<option value="${region.name}">`)}</datalist>`;
}

// ---------------------------------------------------------------------------------------------- hubs

interface HubOptions {
  path: string;
  title: string;
  description: string;
  h1: string;
  intro: Safe | string;
  jobs: SiteJob[];
  trail: Crumb[];
  searchHref: string;
  section?: PageMeta['section'];
  indexable: boolean;
  sections?: Safe[];
  /** Shown between the heading and the list (a map, a row of figures). */
  extra?: Safe;
  feedTitle?: string;
  emptyText?: string;
}

function hub(model: Model, shell: Shell, options: HubOptions): Built {
  const crumbs = breadcrumbs(model, options.trail);
  // An empty page has no feed (there is nothing to put in it).
  const feedPath = options.feedTitle && options.jobs.length ? `/feeds${options.path.replace(/\/$/, '')}.xml` : undefined;
  const more = options.jobs.length - HUB_LIMIT;
  const body = html`<div class="wrap hub">
${crumbs.nav}
<header class="hub-head">
<h1>${options.h1}</h1>
<p class="lead">${options.intro}</p>
<p class="hub-actions"><a class="btn btn-primary" href="${options.searchHref}">Search and filter these jobs</a>${feedPath ? html` <a class="btn" href="${feedPath}">RSS feed</a>` : ''}</p>
</header>
${options.extra ?? ''}
<div class="hub-body">
<section>
<h2 class="list-title">${options.jobs.length > HUB_LIMIT ? `Latest ${HUB_LIMIT} of ${num(options.jobs.length)} postings` : 'Open postings'}</h2>
${options.jobs.length ? cards(options.jobs, HUB_LIMIT) : html`<p class="empty">${options.emptyText ?? 'Nothing open right now. New postings are picked up four times a day.'}</p>`}
${more > 0 ? html`<p class="more"><a class="btn" href="${options.searchHref}">See all ${num(options.jobs.length)} jobs</a></p>` : ''}
</section>
<aside class="hub-side">${options.sections ?? []}</aside>
</div>
</div>`;
  return {
    path: options.path,
    indexable: options.indexable,
    lastmod: newest(options.jobs) || undefined,
    feed: feedPath ? { path: feedPath, title: options.feedTitle!, jobs: options.jobs } : undefined,
    html: page(model, shell, {
      path: options.path, title: options.title, description: options.description, section: options.section, noindex: !options.indexable,
      structured: [crumbs.ld], feed: feedPath ? { path: feedPath, title: options.feedTitle! } : undefined,
    }, body),
  };
}

/** Horizontal bars, one per region, longest first by count. */
function regionBars(model: Model, regionIds: string[]): Safe {
  const rows = regionIds.filter((id) => model.byRegion.has(id)).map((id) => ({ id, name: regionName(model, id), count: model.byRegion.get(id)!.length }))
    .sort((a, b) => b.count - a.count);
  const widest = Math.max(1, ...rows.map((row) => row.count));
  return html`<ul class="region-bars">${rows.map((row) => html`<li><a href="/regions/${row.id}/"><span class="bar-name">${row.name}</span>${raw(`<svg class="bar-track" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect class="bar-bg" width="100" height="8" rx="4"/><rect class="bar-fill" width="${Math.max(2, Math.round((row.count / widest) * 100))}" height="8" rx="4"/></svg>`)}<span class="bar-count">${num(row.count)}</span></a></li>`)}</ul>`;
}

const side = (title: string, links: LinkCount[]) => (links.length ? html`<section class="side-block"><h2>${title}</h2>${linkGrid(links, 'side-links')}</section>` : raw(''));

export function comboExists(model: Model, placeId: string, categoryId: string): boolean {
  const jobs = (model.byPlace.get(placeId) ?? []).filter((job) => job.category === categoryId);
  return categoryId !== 'other' && jobs.length >= MIN_COMBO_JOBS && employersIn(jobs) >= MIN_COMBO_EMPLOYERS;
}

export function placePage(model: Model, shell: Shell, place: Place): Built {
  const jobs = model.byPlace.get(place.id) ?? [];
  const region = regionName(model, place.region);
  const categories = topCounts(jobs, (job) => job.category, 12).map(([id, count]) => ({
    name: categoryName(model, id), count, path: comboExists(model, place.id, id) ? `/locations/${place.id}/${id}/` : q({ where: place.name, cat: id }),
  }));
  const employers = topCounts(jobs, (job) => job.employerId, 12).map(([id, count]) => ({ name: model.employerById.get(id)!.name, count, path: `/employers/${id}/` }));
  const nearby = nearbyPlaces(model, place, 40).slice(0, 10).map((other) => ({ name: other.name, count: model.byPlace.get(other.id)!.length, path: `/locations/${other.id}/` }));
  const sameAsRegion = region === place.name;
  return hub(model, shell, {
    path: `/locations/${place.id}/`,
    title: `Public-sector jobs in ${place.name}, Ontario`,
    description: `${plural(jobs.length, 'open public-sector job')} in ${place.name}${sameAsRegion ? '' : `, ${region}`}: municipal, provincial, hospital, college and agency postings from ${plural(employersIn(jobs), 'employer')}, straight from their career sites.`,
    h1: `Public-sector jobs in ${place.name}`,
    intro: html`${plural(jobs.length, 'open job')} at ${plural(employersIn(jobs), 'public employer')} in ${place.name}${sameAsRegion ? '' : html`, <a href="/regions/${place.region}/">${region}</a>`}. Each one links to the original posting on the employer’s own site.`,
    jobs,
    trail: [{ name: 'Locations', path: '/locations/' }, ...(sameAsRegion ? [] : [{ name: region, path: `/regions/${place.region}/` }]), { name: place.name }],
    searchHref: q({ where: place.name }),
    section: 'locations',
    indexable: jobs.length >= MIN_PLACE_JOBS,
    feedTitle: `Public-sector jobs in ${place.name}`,
    sections: [side(`Jobs in ${place.name} by category`, categories), side('Employers hiring here', employers), side('Nearby', nearby)],
  });
}

export function comboPage(model: Model, shell: Shell, place: Place, categoryId: string): Built {
  const jobs = (model.byPlace.get(place.id) ?? []).filter((job) => job.category === categoryId);
  const name = categoryName(model, categoryId);
  const others = topCounts(model.byPlace.get(place.id) ?? [], (job) => job.category, 30)
    .filter(([id]) => id !== categoryId && comboExists(model, place.id, id))
    .map(([id, count]) => ({ name: categoryName(model, id), count, path: `/locations/${place.id}/${id}/` }));
  const elsewhere = nearbyPlaces(model, place, 60).filter((other) => comboExists(model, other.id, categoryId)).slice(0, 8)
    .map((other) => ({ name: `${name} jobs in ${other.name}`, path: `/locations/${other.id}/${categoryId}/` }));
  return hub(model, shell, {
    path: `/locations/${place.id}/${categoryId}/`,
    title: `${name} jobs in ${place.name}, public sector`,
    description: `${plural(jobs.length, `open ${name.toLowerCase()} job`)} with public employers in ${place.name}, Ontario. Pay, closing dates and a direct link to each original posting.`,
    h1: `${name} jobs in ${place.name}`,
    intro: `${plural(jobs.length, 'open job')} in ${name.toLowerCase()} at ${plural(employersIn(jobs), 'public employer')} in ${place.name}.`,
    jobs,
    trail: [{ name: 'Locations', path: '/locations/' }, { name: place.name, path: `/locations/${place.id}/` }, { name }],
    searchHref: q({ where: place.name, cat: categoryId }),
    section: 'locations',
    indexable: true,
    sections: [side(`More in ${place.name}`, others), side('Nearby', elsewhere), side('Everywhere', [{ name: `All ${name.toLowerCase()} jobs`, path: `/categories/${categoryId}/` }])],
  });
}

export function regionPage(model: Model, shell: Shell, regionId: string): Built {
  const name = regionName(model, regionId);
  const jobs = model.byRegion.get(regionId) ?? [];
  const places = topCounts(jobs, (job) => job.placeId, 40).map(([id, count]) => ({ name: model.gaz.byId.get(id)!.name, count, path: `/locations/${id}/` }));
  const categories = topCounts(jobs, (job) => job.category, 10).map(([id, count]) => ({ name: categoryName(model, id), count, path: q({ where: name, cat: id }) }));
  return hub(model, shell, {
    path: `/regions/${regionId}/`,
    title: `Public-sector jobs in ${name}`,
    description: `${plural(jobs.length, 'open public-sector job')} across ${name}, Ontario, from ${plural(employersIn(jobs), 'employer')}: municipalities, hospitals, schools, agencies and more.`,
    h1: `Public-sector jobs in ${name}`,
    intro: `${plural(jobs.length, 'open job')} at ${plural(employersIn(jobs), 'public employer')} across ${name}.`,
    jobs,
    trail: [{ name: 'Locations', path: '/locations/' }, { name }],
    searchHref: q({ where: name }),
    section: 'locations',
    indexable: jobs.length >= MIN_PLACE_JOBS,
    feedTitle: `Public-sector jobs in ${name}`,
    sections: [
      ...model.areas.filter((area) => area.regions.includes(regionId)).map((area) => side(`The rest of the ${area.short}`, [{ name: `All of the ${area.short}`, count: model.byArea.get(area.id)!.length, path: `/${area.id}/` }])),
      side('Places', places), side('Categories', categories), payBlock(jobs, `Pay in ${name}`),
    ],
  });
}

/** "Hospitals and health care post 62% of them." for the biggest sector in a list. */
function topSectorLine(model: Model, jobs: SiteJob[]): string {
  const [top] = topCounts(jobs, (job) => job.employer.sector, 1);
  if (!top || !jobs.length) return '';
  return `${sectorName(model, top[0])} post ${Math.round((top[1] / jobs.length) * 100)}% of them.`;
}

export function areaPage(model: Model, shell: Shell, areaId: string): Built {
  const area = model.areas.find((item) => item.id === areaId)!;
  const jobs = model.byArea.get(areaId) ?? [];
  const regionIds = new Set(area.regions);
  const categories = topCounts(jobs, (job) => job.category, 12).filter(([id]) => id !== 'other').map(([id, count]) => ({ name: categoryName(model, id), count, path: q({ where: area.short, cat: id }) }));
  const employers = topCounts(jobs, (job) => job.employerId, 12).map(([id, count]) => ({ name: model.employerById.get(id)!.name, count, path: `/employers/${id}/` }));
  const weekAgo = new Date(Date.parse(model.today + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  const fresh = jobs.filter((job) => job.dateKnown && job.date >= weekAgo).length;
  const closing = jobs.filter((job) => job.closingSoon).length;
  const gov = jobs.filter((job) => model.sectors.find((sector) => sector.id === job.employer.sector)?.gov).length;
  const extra = html`<div class="area-top">
<ul class="stats">
<li><a href="${q({ where: area.short })}"><b>${num(jobs.length)}</b><span>open postings</span></a></li>
<li><a href="${q({ where: area.short, sector: 'gov' })}"><b>${num(gov)}</b><span>government only</span></a></li>
<li><a href="${q({ where: area.short, days: '7' })}"><b>${num(fresh)}</b><span>new this week</span></a></li>
<li><a href="${q({ where: area.short, sort: 'closing' })}"><b>${num(closing)}</b><span>closing soon</span></a></li>
</ul>
<div class="where-grid">
${placeMap(model, {
    places: model.gaz.places.filter((place) => regionIds.has(place.region)),
    context: model.gaz.places, highlight: regionIds, maxRadius: 30, labels: 10, width: 640,
    label: `Map of open public-sector postings across the ${area.short}, by town`,
    caption: 'Each circle is a town, sized by its open postings. Hover for the count, click for the jobs.',
  })}
<div class="gta-card">
<p class="gta-big"><b>${num(jobs.length)}</b> open across the ${area.short}</p>
<p class="muted small">From ${plural(employersIn(jobs), 'employer')}. ${topSectorLine(model, jobs)}</p>
${regionBars(model, area.regions)}
<p><a class="btn btn-primary" href="${q({ where: area.short })}">Search GTA jobs</a></p>
</div>
</div>
</div>`;
  return hub(model, shell, {
    path: `/${area.id}/`,
    title: `Public-sector jobs in the ${area.short} (${area.name})`,
    description: `${plural(jobs.length, 'open public-sector job')} across Toronto, Peel, York, Durham and Halton from ${plural(employersIn(jobs), 'employer')}: cities, regions, hospitals, transit, colleges and agencies, straight from their career sites.`,
    h1: `Public-sector jobs in the ${area.short}`,
    intro: html`${plural(jobs.length, 'open job')} at ${plural(employersIn(jobs), 'public employer')} across Toronto, Peel, York, Durham and Halton. Same deal as everywhere else here: every posting links back to the employer, and you apply on their site.`,
    jobs,
    trail: [{ name: 'Locations', path: '/locations/' }, { name: area.name }],
    searchHref: q({ where: area.short }),
    section: 'gta',
    indexable: jobs.length > 0,
    feedTitle: `Public-sector jobs in the ${area.short}`,
    extra,
    sections: [payBlock(jobs, `Pay in the ${area.short}`), side('Kinds of work', categories), side('Hiring the most', employers)],
  });
}

export function categoryPage(model: Model, shell: Shell, categoryId: string): Built {
  const name = categoryName(model, categoryId);
  const jobs = model.byCategory.get(categoryId) ?? [];
  const places = topCounts(jobs, (job) => job.placeId, 14).map(([id, count]) => ({
    name: model.gaz.byId.get(id)!.name, count, path: comboExists(model, id, categoryId) ? `/locations/${id}/${categoryId}/` : q({ where: model.gaz.byId.get(id)!.name, cat: categoryId }),
  }));
  const employers = topCounts(jobs, (job) => job.employerId, 10).map(([id, count]) => ({ name: model.employerById.get(id)!.name, count, path: `/employers/${id}/` }));
  return hub(model, shell, {
    path: `/categories/${categoryId}/`,
    title: `${name} jobs in Ontario’s public sector`,
    description: `${plural(jobs.length, `open ${name.toLowerCase()} job`)} with public employers across southern Ontario, from cities and regions to hospitals, colleges and agencies. Updated four times a day.`,
    h1: `${name} jobs`,
    intro: `${plural(jobs.length, 'open job')} in ${name.toLowerCase()} at ${plural(employersIn(jobs), 'public employer')} across southern Ontario.`,
    jobs,
    trail: [{ name: 'Categories', path: '/categories/' }, { name }],
    searchHref: q({ cat: categoryId }),
    section: 'categories',
    indexable: jobs.length > 0 && categoryId !== 'other',
    feedTitle: `${name} jobs · Public Jobs`,
    sections: [payBlock(jobs, 'Pay in this category'), side('Where the jobs are', places), side('Employers hiring', employers)],
  });
}

export function sectorPage(model: Model, shell: Shell, sectorId: string): Built {
  const sector = model.sectors.find((item) => item.id === sectorId)!;
  const jobs = model.bySector.get(sectorId) ?? [];
  const employers = model.employers.filter((employer) => employer.sector === sectorId)
    .map((employer) => ({ name: employer.name, count: model.byEmployer.get(employer.id)?.length ?? 0, path: `/employers/${employer.id}/` }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 30);
  return hub(model, shell, {
    path: `/sectors/${sectorId}/`,
    title: `${sector.name}: jobs in southern Ontario`,
    description: `${plural(jobs.length, 'open job')} in ${sector.name.toLowerCase()} across southern Ontario, from ${plural(employersIn(jobs), 'employer')}. Collected from each employer’s own career site.`,
    h1: `${sector.name} jobs`,
    intro: `${plural(jobs.length, 'open job')} at ${plural(employersIn(jobs), 'employer')} in this sector.`,
    jobs,
    trail: [{ name: 'Sectors', path: '/sectors/' }, { name: sector.name }],
    searchHref: q({ sector: sectorId }),
    indexable: jobs.length > 0,
    feedTitle: `${sector.name} jobs · Public Jobs`,
    sections: [side('Employers', employers)],
  });
}

export function employerPage(model: Model, shell: Shell, employer: Employer): Built {
  const jobs = model.byEmployer.get(employer.id) ?? [];
  const home = model.gaz.byId.get(employer.place)!;
  const health = model.health[employer.id];
  const linkOnly = employer.adapter === 'link-only';
  const path = `/employers/${employer.id}/`;
  const crumbs = breadcrumbs(model, [{ name: 'Employers', path: '/employers/' }, { name: employer.name }]);
  const host = hostOf(employer.careersUrl);
  const status = linkOnly
    ? html`<p class="notice"><b>We link to this employer rather than list its jobs.</b> ${employer.note ?? ''}</p>`
    : health?.status === 'failed' && health.lastOk
      ? html`<p class="notice">We could not reach this career site on the last check, so the list below is from ${torontoDateTime(health.lastOk)}. The employer’s own site is always the final word.</p>`
      : html`<p class="muted small">Last checked ${torontoDateTime(health?.lastOk ?? null)} (Toronto time). <a href="/sources/">How this works</a></p>`;
  const others = model.employers.filter((other) => other.id !== employer.id && other.place === employer.place && (model.byEmployer.get(other.id)?.length ?? 0) > 0)
    .map((other) => ({ name: other.name, count: model.byEmployer.get(other.id)!.length, path: `/employers/${other.id}/` }))
    .sort((a, b) => b.count - a.count).slice(0, 8);
  const body = html`<div class="wrap hub">
${crumbs.nav}
<header class="hub-head">
<p class="eyebrow">${employer.kind} · <a href="/locations/${home.id}/">${home.name}</a> · <a href="/sectors/${employer.sector}/">${sectorName(model, employer.sector)}</a></p>
<h1>${employer.name} jobs</h1>
<p class="lead">${linkOnly ? `Find current openings on ${employer.name}’s own career site.` : jobs.length ? `${plural(jobs.length, 'open job')} right now, collected from ${employer.name}’s career site.` : `No open postings on ${employer.name}’s career site right now.`}</p>
<p class="hub-actions"><a class="btn ${linkOnly ? 'btn-primary' : ''}" href="${employer.careersUrl}" rel="noopener">Careers at ${host}</a>${jobs.length > 3 ? html` <a class="btn" href="${q({ employer: employer.name })}">Search and filter</a>` : ''}${jobs.length ? html` <a class="btn" href="/feeds/employers/${employer.id}.xml">RSS feed</a>` : ''}</p>
${status}
</header>
<div class="hub-body">
<section>
<h2 class="list-title">${linkOnly ? 'Where to look' : 'Open postings'}</h2>
${linkOnly ? html`<p class="empty">Current openings are listed on <a href="${employer.careersUrl}" rel="noopener">${host}</a>.</p>` : ''}
${jobs.length ? cards(jobs, 60) : linkOnly ? '' : html`<p class="empty">Nothing open right now. We check four times a day.</p>`}
${jobs.length > 60 ? html`<details class="all-jobs" open><summary>All other open postings (${num(jobs.length - 60)})</summary>${compactList(jobs.slice(60))}</details>` : ''}
</section>
<aside class="hub-side">${side(`Also hiring in ${home.name}`, others)}</aside>
</div>
</div>`;
  const indexable = !linkOnly && jobs.length > 0;
  return {
    path, indexable, lastmod: newest(jobs) || undefined,
    feed: jobs.length ? { path: `/feeds/employers/${employer.id}.xml`, title: `${employer.name} jobs`, jobs } : undefined,
    html: page(model, shell, {
      path, section: 'employers', noindex: !indexable,
      title: `${employer.name} jobs${jobs.length ? ` (${num(jobs.length)} open)` : ''}`,
      description: linkOnly
        ? `Where to find current job openings at ${employer.name} (${home.name}, Ontario).`
        : `${plural(jobs.length, 'open job')} at ${employer.name} in ${home.name}, Ontario, with pay, closing dates and a direct link to each original posting.`,
      structured: [crumbs.ld],
      feed: jobs.length ? { path: `/feeds/employers/${employer.id}.xml`, title: `${employer.name} jobs` } : undefined,
    }, body),
  };
}

function listing(model: Model, shell: Shell, options: { path: string; title: string; description: string; h1: string; intro: string; jobs: SiteJob[]; searchHref: string; indexable: boolean; feedTitle?: string }): Built {
  return hub(model, shell, { ...options, trail: [{ name: options.h1 }], section: 'jobs' });
}

export function specialPages(model: Model, shell: Shell): Built[] {
  const weekAgo = new Date(Date.parse(model.today + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  const fresh = model.jobs.filter((job) => job.dateKnown && job.date >= weekAgo);
  const closing = model.jobs.filter((job) => job.closingSoon).sort((a, b) => a.closesAt!.localeCompare(b.closesAt!) || a.path.localeCompare(b.path));
  const students = model.jobs.filter((job) => job.student);
  return [
    listing(model, shell, {
      path: '/new/', h1: 'New this week', title: 'New public-sector jobs this week', jobs: fresh, searchHref: q({ days: '7' }), indexable: false,
      description: 'Public-sector jobs in southern Ontario posted in the last seven days.', intro: `${plural(fresh.length, 'job')} posted in the last seven days.`, feedTitle: 'New public-sector jobs · Public Jobs',
    }),
    listing(model, shell, {
      path: '/closing-soon/', h1: 'Closing soon', title: 'Public-sector jobs closing soon', jobs: closing, searchHref: q({ sort: 'closing' }), indexable: false,
      description: `Public-sector jobs in southern Ontario that close within ${CLOSING_SOON_DAYS} days.`, intro: `${plural(closing.length, 'job')} closing in the next ${CLOSING_SOON_DAYS} days, soonest first.`,
    }),
    listing(model, shell, {
      path: '/students/', h1: 'Student, co-op and summer jobs', title: 'Student, co-op and summer jobs in Ontario’s public sector', jobs: students, searchHref: q({ student: '1' }), indexable: students.length > 0,
      description: `${plural(students.length, 'student, co-op, intern and summer job')} with cities, regions, hospitals, agencies and colleges across southern Ontario.`,
      intro: `${plural(students.length, 'open posting')} for students: co-op terms, internships, summer and part-time student positions.`, feedTitle: 'Student and co-op jobs · Public Jobs',
    }),
  ];
}

// ------------------------------------------------------------------------------------------ directories

export function employersIndex(model: Model, shell: Shell): Built {
  const path = '/employers/';
  const crumbs = breadcrumbs(model, [{ name: 'Employers' }]);
  const collected = model.employers.filter((employer) => employer.adapter !== 'link-only').length;
  const body = html`<div class="wrap">
${crumbs.nav}
<header class="hub-head"><h1>Employers</h1>
<p class="lead">${num(model.employers.length)} public employers across southern Ontario. We collect postings from ${num(collected)} of them and link to the rest.</p>
<label class="field filter-field"><span class="label">Find an employer</span><input type="search" data-filter-list="#employer-list" placeholder="Type a name or town" autocomplete="off"></label></header>
<div id="employer-list">
${model.sectors.map((sector) => {
    const list = model.employers.filter((employer) => employer.sector === sector.id);
    if (!list.length) return '';
    return html`<section class="dir-group"><h2 id="${sector.id}">${sector.name} <span class="count">${num(list.length)}</span></h2>
<ul class="dir">${list.map((employer) => {
      const count = model.byEmployer.get(employer.id)?.length ?? 0;
      return html`<li data-text="${`${employer.name} ${model.gaz.byId.get(employer.place)!.name}`.toLowerCase()}"><a href="/employers/${employer.id}/">${employer.name}</a> <span class="muted">${model.gaz.byId.get(employer.place)!.name}</span> ${employer.adapter === 'link-only' ? html`<span class="tag">link only</span>` : html`<span class="count">${num(count)}</span>`}</li>`;
    })}</ul></section>`;
  })}
</div>
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, section: 'employers', title: 'Public-sector employers in southern Ontario', description: `Browse ${num(model.employers.length)} public employers in southern Ontario, from municipalities and regions to hospitals, universities, colleges, agencies, police and utilities, and see who is hiring now.`, structured: [crumbs.ld] }, body) };
}

export function locationsIndex(model: Model, shell: Shell): Built {
  const path = '/locations/';
  const crumbs = breadcrumbs(model, [{ name: 'Locations' }]);
  const body = html`<div class="wrap">
${crumbs.nav}
<header class="hub-head"><h1>Locations</h1><p class="lead">Public-sector jobs by region and municipality, from Windsor to Ottawa and north to Sudbury and North Bay.</p></header>
<div class="region-grid">
${model.regions.filter((region) => model.byRegion.has(region.id)).map((region) => {
    const places = topCounts(model.byRegion.get(region.id)!, (job) => job.placeId, 100).sort((a, b) => model.gaz.byId.get(a[0])!.name.localeCompare(model.gaz.byId.get(b[0])!.name));
    return html`<section class="region-card"><h2><a href="/regions/${region.id}/">${region.name}</a> <span class="count">${num(model.byRegion.get(region.id)!.length)}</span></h2>
${linkGrid(places.map(([id, count]) => ({ name: model.gaz.byId.get(id)!.name, count, path: `/locations/${id}/` })), 'inline-links')}</section>`;
  })}
</div>
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, section: 'locations', title: 'Public-sector jobs by location in southern Ontario', description: 'Find public-sector jobs near you: browse every region, city and town in southern Ontario with open municipal, hospital, college and agency postings.', structured: [crumbs.ld] }, body) };
}

export function categoriesIndex(model: Model, shell: Shell): Built {
  const path = '/categories/';
  const crumbs = breadcrumbs(model, [{ name: 'Categories' }]);
  const body = html`<div class="wrap">
${crumbs.nav}
<header class="hub-head"><h1>Categories</h1><p class="lead">The kinds of work public employers hire for, from water treatment to nursing to planning.</p></header>
${linkGrid(model.categories.filter((category) => model.byCategory.has(category.id)).map((category) => ({ name: category.name, count: model.byCategory.get(category.id)!.length, path: `/categories/${category.id}/` })), 'tile-grid')}
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, section: 'categories', title: 'Public-sector jobs by category', description: 'Browse public-sector jobs in southern Ontario by type of work: administration, engineering, health care, IT, planning, parks, transit, water and more.', structured: [crumbs.ld] }, body) };
}

export function sectorsIndex(model: Model, shell: Shell): Built {
  const path = '/sectors/';
  const crumbs = breadcrumbs(model, [{ name: 'Sectors' }]);
  const gov = model.jobs.filter((job) => model.sectors.find((sector) => sector.id === job.employer.sector)?.gov).length;
  const body = html`<div class="wrap">
${crumbs.nav}
<header class="hub-head"><h1>Sectors</h1><p class="lead">The public sector is more than government. Pick a slice, or see <a href="${q({ sector: 'gov' })}">government only (${num(gov)} jobs)</a>: municipal, provincial, federal, police, transit, utilities, libraries, conservation and housing, without hospitals and schools.</p></header>
${linkGrid(model.sectors.map((sector) => ({ name: sector.name, count: model.bySector.get(sector.id)?.length ?? 0, path: `/sectors/${sector.id}/` })), 'tile-grid')}
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, title: 'Public-sector jobs by sector', description: 'Municipal, provincial, federal, health, education, police, transit, utilities, libraries and more: browse southern Ontario public-sector jobs by sector.', structured: [crumbs.ld] }, body) };
}

// ----------------------------------------------------------------------------------------------- home

export function homePage(model: Model, shell: Shell): Built {
  const collected = model.employers.filter((employer) => employer.adapter !== 'link-only').length;
  const weekAgo = new Date(Date.parse(model.today + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  const fresh = model.jobs.filter((job) => job.dateKnown && job.date >= weekAgo).length;
  const closing = model.jobs.filter((job) => job.closingSoon).length;
  const students = model.jobs.filter((job) => job.student).length;
  const gov = model.jobs.filter((job) => model.sectors.find((sector) => sector.id === job.employer.sector)?.gov).length;
  const regions = model.regions.filter((region) => model.byRegion.has(region.id)).map((region) => ({ name: region.name, count: model.byRegion.get(region.id)!.length, path: `/regions/${region.id}/` }));
  const categories = model.categories.filter((category) => category.id !== 'other' && model.byCategory.has(category.id)).map((category) => ({ name: category.name, count: model.byCategory.get(category.id)!.length, path: `/categories/${category.id}/` }));
  const sectors = model.sectors.filter((sector) => model.bySector.has(sector.id)).map((sector) => ({ name: sector.name, count: model.bySector.get(sector.id)!.length, path: `/sectors/${sector.id}/` }));
  const employers = topCounts(model.jobs, (job) => job.employerId, 12).map(([id, count]) => ({ name: model.employerById.get(id)!.name, count, path: `/employers/${id}/` }));
  const latest = model.jobs.filter((job) => job.dateKnown).slice(0, 8);
  // Postings first seen on each of the last 45 days, so a returning visitor can be told how many are new to them.
  const monthAgo = new Date(Date.parse(model.today + 'T00:00:00Z') - 45 * 86400000).toISOString().slice(0, 10);
  const addedByDay: Record<string, number> = {};
  for (const job of model.jobs) if (!job.bootstrap && job.firstSeen >= monthAgo) addedByDay[job.firstSeen] = (addedByDay[job.firstSeen] ?? 0) + 1;
  const gta = model.areas.find((area) => area.id === 'gta')!;
  const gtaJobs = model.byArea.get('gta') ?? [];
  const gtaRegions = gta.regions.filter((id) => model.byRegion.has(id)).map((id) => ({ id, name: regionName(model, id), count: model.byRegion.get(id)!.length }));
  const jump = [
    { name: 'GTA', path: '/gta/', count: gtaJobs.length },
    ...gtaRegions.map((region) => ({ name: region.name.replace(/ Region$/, ''), path: `/regions/${region.id}/`, count: region.count })),
    ...['hamilton', 'waterloo-region', 'ottawa'].filter((id) => model.byRegion.has(id)).map((id) => ({ name: regionName(model, id).replace(/ Region$/, ''), path: `/regions/${id}/`, count: model.byRegion.get(id)!.length })),
  ];
  const gtaShare = model.jobs.length ? Math.round((gtaJobs.length / model.jobs.length) * 100) : 0;
  const body = html`<section class="hero">
<div class="wrap hero-grid">
<div class="hero-intro">
<p class="eyebrow">toronto + the gta · and the rest of southern ontario</p>
<h1>Public-sector jobs in the GTA and southern Ontario, in one place.<span class="cursor" aria-hidden="true"></span></h1>
<p class="lead">Cities, regions, hospitals, transit, colleges and agencies, read straight from their own career sites four times a day. You still apply on the employer’s site, this just saves you checking ${num(collected)} of them.</p>
</div>
<div class="hero-search">
<form class="home-search" action="/jobs/" method="get" role="search">
<label class="field grow"><span class="label">What</span><input type="search" name="q" placeholder="Job title or keyword" autocomplete="off"></label>
<label class="field grow"><span class="label">Where</span><input type="text" name="where" list="places" placeholder="GTA, a city, town or region" autocomplete="off"></label>
<button class="btn btn-primary" type="submit">Search jobs →</button>
</form>
${placeOptions(model)}
<nav class="jump" aria-label="Jump to an area"><span class="label">Jump to</span>${jump.map((item) => html`<a href="${item.path}">${item.name} <span class="count">${num(item.count)}</span></a>`)}</nav>
</div>
<aside class="hero-note" aria-labelledby="why">
<h2 class="kicker" id="why">Why I built this</h2>
<p>Hi, I’m <a href="${model.owner.url}/">Mesh</a>. Every city, hospital, college and agency in Ontario runs its own career site, and none of them talk to each other. If you wanted a public-sector job in the GTA you had to open a few dozen tabs, and then do it again next week.</p>
<p>So I built this, and now it’s one search. It costs me $0 a month to run (it sits on a subdomain of my own site, which I was paying for anyway), and it still gets things wrong sometimes, so if you spot something, <a href="${model.contactUrl}">tell me</a>.</p>
<p class="hero-note-links"><a href="${model.owner.story}">The longer story</a><a href="${model.owner.url}/projects/">My other projects</a></p>
</aside>
<div class="hero-stats">
<ul class="stats">
<li><a href="/jobs/"><b>${num(model.jobs.length)}</b><span>open postings</span></a></li>
<li><a href="/gta/"><b>${num(gtaJobs.length)}</b><span>in the gta</span></a></li>
<li><a href="/new/"><b>${num(fresh)}</b><span>new this week</span></a></li>
<li><a href="/closing-soon/"><b>${num(closing)}</b><span>closing soon</span></a></li>
</ul>
<ul class="quick">
<li><a href="${q({ sector: 'gov' })}">government only <span class="count">${num(gov)}</span></a></li>
<li><a href="/students/">students &amp; co-op <span class="count">${num(students)}</span></a></li>
<li><a href="/employers/">${num(model.employers.length)} employers</a></li>
<li data-since data-added="${JSON.stringify(addedByDay)}" hidden><a href="/jobs/">new since your last visit <span class="count" data-since-count></span></a></li>
</ul>
</div>
</div>
</section>
<div class="wrap home">
<section class="where">
<div class="section-head"><h2>Where the jobs are</h2><a href="/locations/">All locations</a></div>
<div class="where-grid">
${placeMap(model, {
    places: model.gaz.places,
    highlight: new Set(gta.regions), maxRadius: 22,
    label: `Map of open public-sector postings across southern Ontario by town, with the GTA highlighted`,
    caption: html`Each circle is a town, sized by its open postings. <span class="key-hot">Gold</span> is the GTA.`,
  })}
<div class="gta-card">
<p class="gta-big"><b>${num(gtaJobs.length)}</b> open in the GTA</p>
<p class="muted small">That is ${gtaShare}% of everything here, from ${plural(employersIn(gtaJobs), 'employer')}.</p>
${regionBars(model, gta.regions)}
<p><a class="btn btn-primary" href="/gta/">Browse GTA jobs</a></p>
</div>
</div>
</section>
<section><div class="section-head"><h2>Just posted</h2><a href="/new/">All new jobs</a></div>${cards(latest)}</section>
<section><div class="section-head"><h2>How busy it has been</h2><a href="/sources/">Sources</a></div>${activityChart(model)}</section>
<section><div class="section-head"><h2>Browse by region</h2><a href="/locations/">All locations</a></div>${linkGrid(regions, 'tile-grid')}</section>
<section><div class="section-head"><h2>Browse by category</h2><a href="/categories/">All categories</a></div>${linkGrid(categories, 'tile-grid')}</section>
<section class="two-col">
<div><div class="section-head"><h2>By sector</h2><a href="/sectors/">About sectors</a></div>${linkGrid(sectors, 'side-links')}</div>
<div><div class="section-head"><h2>Hiring the most right now</h2><a href="/employers/">All ${num(model.employers.length)} employers</a></div>${linkGrid(employers, 'side-links')}</div>
</section>
<section class="how">
<h2>How it works</h2>
<ul class="how-grid">
<li><h3>Straight from the source</h3><p>Every posting comes from the employer’s own career site and links back to it. You apply there, not here.</p></li>
<li><h3>Read four times a day</h3><p>${num(collected)} career sites get read through the working day. Closed postings drop off and new ones show up within hours.</p></li>
<li><h3>No account, no email</h3><p>Saved jobs and searches live in your browser, there is nothing to sign up for and nothing tracking you. If you like feeds, <a href="/feeds/">there are RSS feeds</a>.</p></li>
</ul>
<p class="muted small">Last updated ${torontoDateTime(model.lastRun)} (Toronto time). <a href="/sources/">See every source and its status</a>.</p>
</section>
</div>`;
  const structured = [
    jsonLd({
      '@context': 'https://schema.org', '@type': 'WebSite', name: model.siteName, url: model.siteUrl + '/', inLanguage: 'en-CA',
      description: 'Independent listing of public-sector jobs across southern Ontario, collected from employers’ own career sites.',
      creator: { '@type': 'Person', '@id': `${model.owner.url}/#person`, name: model.owner.name, url: model.owner.url },
      publisher: { '@id': `${model.owner.url}/#person` },
    }),
  ];
  return {
    path: '/', indexable: true, lastmod: newest(model.jobs) || undefined,
    html: page(model, shell, {
      path: '/', title: 'Public-sector jobs in the GTA and southern Ontario · Public Jobs',
      description: `${num(model.jobs.length)} open public-sector jobs in the GTA and southern Ontario: municipal, provincial, federal, hospital, college, transit and utility postings, straight from employers’ career sites. Updated four times a day.`,
      structured, feed: { path: '/feeds/all.xml', title: 'Newest public-sector jobs · Public Jobs' },
    }, body),
  };
}

// --------------------------------------------------------------------------------------------- search

export function searchPage(model: Model, shell: Shell, indexPath: string): Built {
  const path = '/jobs/';
  const employers = model.employers.filter((employer) => model.byEmployer.has(employer.id));
  const pay = [40000, 50000, 60000, 70000, 80000, 100000, 120000, 150000];
  const body = html`<div class="wrap search-page" data-index="${indexPath}" data-today="${model.today}">
<h1 class="search-title">Search public-sector jobs</h1>
<form class="search" id="search" action="/jobs/" method="get" role="search">
<div class="search-main">
<label class="field grow"><span class="label">Keywords</span><input type="search" name="q" placeholder="Job title, skill or employer" autocomplete="off"></label>
<label class="field grow"><span class="label">Where</span><input type="text" name="where" list="places" placeholder="City, town or region" autocomplete="off"></label>
<label class="field"><span class="label">Within</span><select name="km"><option value="">This place only</option><option value="10">10 km</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option></select></label>
<button class="btn btn-primary" type="submit">Search</button>
</div>
<p class="near"><button class="linklike" type="button" data-near-me hidden>Use my location</button><span class="muted small" data-where-hint></span></p>
<details class="filters"><summary>Filters<span class="count" data-filter-count hidden></span></summary>
<div class="filter-grid">
<label class="field"><span class="label">Sector</span><select name="sector"><option value="">All sectors</option><option value="gov">Government only</option>${model.sectors.map((sector) => html`<option value="${sector.id}">${sector.short}</option>`)}</select></label>
<label class="field"><span class="label">Category</span><select name="cat"><option value="">All categories</option>${model.categories.map((category) => html`<option value="${category.id}">${category.name}</option>`)}</select></label>
<label class="field"><span class="label">Job type</span><select name="type"><option value="">Any type</option>${model.jobTypes.map((type) => html`<option value="${type.id}">${type.name}</option>`)}</select></label>
<label class="field"><span class="label">Pay at least</span><select name="min"><option value="">Any pay</option>${pay.map((amount) => html`<option value="${amount}">$${num(amount)} a year</option>`)}</select></label>
<label class="field"><span class="label">Employer</span><input type="text" name="employer" list="employers" placeholder="Any employer" autocomplete="off"></label>
<label class="field"><span class="label">Posted</span><select name="days"><option value="">Any time</option><option value="1">Since yesterday</option><option value="3">Last 3 days</option><option value="7">Last 7 days</option><option value="14">Last 14 days</option></select></label>
<fieldset class="checks"><legend class="label">Only show</legend>
<label><input type="checkbox" name="student" value="1"> Student / co-op</label>
<label><input type="checkbox" name="french" value="1"> Bilingual (French)</label>
<label><input type="checkbox" name="remote" value="1"> Remote or hybrid</label>
<label><input type="checkbox" name="pay" value="1"> Pay shown</label>
</fieldset>
</div>
</details>
<datalist id="employers">${employers.map((employer) => html`<option value="${employer.name}">`)}</datalist>
${placeOptions(model)}
</form>
<div class="results-bar">
<p class="results-count" data-count role="status" aria-live="polite">${plural(model.jobs.length, 'job')}</p>
<div class="results-tools">
<button class="btn btn-small" type="button" data-gov aria-pressed="false">Government only</button>
<button class="btn btn-small" type="button" data-save-search hidden>Save this search</button>
<button class="btn btn-small" type="button" data-clear hidden>Clear filters</button>
<label class="sort"><span class="label">Sort</span><select name="sort" form="search"><option value="">Newest</option><option value="closing">Closing soonest</option><option value="pay">Highest pay</option><option value="near">Nearest</option></select></label>
</div>
</div>
<div class="split">
<section class="results">
<h2 class="visually-hidden">Results</h2>
<div data-results>${cards(model.jobs, 30)}</div>
<p class="more"><button class="btn" type="button" data-more hidden>Show more</button></p>
<noscript><p class="notice">Search and filters need JavaScript. Without it you can still browse by <a href="/locations/">location</a>, <a href="/categories/">category</a> or <a href="/employers/">employer</a>.</p></noscript>
</section>
<aside class="pane" data-pane aria-label="Selected posting" hidden></aside>
</div>
</div>`;
  return {
    path, indexable: true, lastmod: newest(model.jobs) || undefined,
    html: page(model, shell, {
      path, section: 'jobs', scripts: ['client/search.js'], bodyClass: 'is-search',
      title: 'Search public-sector jobs in southern Ontario',
      description: `Search ${num(model.jobs.length)} open public-sector jobs by keyword, place and distance, sector, category, pay and job type. No account needed.`,
    }, body),
  };
}

// --------------------------------------------------------------------------------------- static pages

export function savedPage(model: Model, shell: Shell, indexPath: string): Built {
  const path = '/saved/';
  const body = html`<div class="wrap prose-page" data-saved-page data-index="${indexPath}">
<h1>Saved</h1>
<p class="lead">Jobs and searches you save stay in this browser. Nothing gets sent anywhere, so there is no account to make and nothing to delete later.</p>
<section><div class="section-head"><h2>Saved jobs</h2><button class="btn btn-small" type="button" data-share-saved hidden>Copy a link to this list</button></div>
<div data-saved-jobs><p class="empty">No saved jobs yet. Use the Save button on any posting.</p></div></section>
<section><h2>Saved searches</h2>
<div data-saved-searches><p class="empty">No saved searches yet. Run a search and choose “Save this search”.</p></div></section>
<p class="muted small">Some browsers clear this kind of storage after a week or so without a visit. “Copy a link to this list” gives you a link that restores your saved jobs anywhere.</p>
<noscript><p class="notice">Saving needs JavaScript.</p></noscript>
</div>`;
  return { path, indexable: false, html: page(model, shell, { path, section: 'saved', noindex: true, scripts: ['client/saved.js'], title: 'Saved jobs and searches', description: 'Your saved jobs and searches, kept in this browser.' }, body) };
}

export function sourcesPage(model: Model, shell: Shell): Built {
  const path = '/sources/';
  const crumbs = breadcrumbs(model, [{ name: 'Sources' }]);
  const collected = model.employers.filter((employer) => employer.adapter !== 'link-only');
  const failing = collected.filter((employer) => model.health[employer.id]?.status === 'failed').length;
  const row = (employer: Employer) => {
    const health = model.health[employer.id];
    const linkOnly = employer.adapter === 'link-only';
    const status = linkOnly ? html`<span class="tag">link only</span>` : health?.status === 'ok' ? html`<span class="tag ok">ok</span>` : health?.status === 'failed' ? html`<span class="tag warn">not reached</span>` : html`<span class="tag">pending</span>`;
    return html`<tr data-text="${employer.name.toLowerCase()}"><td><a href="/employers/${employer.id}/">${employer.name}</a></td><td>${sectorName(model, employer.sector)}</td><td>${status}</td><td class="num">${linkOnly ? '' : num(model.byEmployer.get(employer.id)?.length ?? 0)}</td><td>${linkOnly ? employer.note ?? '' : torontoDateTime(health?.lastOk ?? null)}</td></tr>`;
  };
  const body = html`<div class="wrap prose-page">
${crumbs.nav}
<h1>Sources and status</h1>
<p class="lead">Every employer on the list, where its postings come from, and when its career site was last read. Last run: ${torontoDateTime(model.lastRun)} (Toronto time).</p>
<p>${num(collected.length)} career sites are collected${failing ? html`. ${num(failing)} could not be reached on the last run and show their previous list` : ''}. ${num(model.employers.length - collected.length)} more are <b>link only</b>. Their career systems ask automated tools to stay out, block them, or need a signed-in browser, so this site sends you there instead of copying from them.</p>
<label class="field filter-field"><span class="label">Find a source</span><input type="search" data-filter-list="#sources" placeholder="Type a name" autocomplete="off"></label>
<div class="table-wrap"><table id="sources"><thead><tr><th>Employer</th><th>Sector</th><th>Status</th><th class="num">Open</th><th>Last read / note</th></tr></thead>
<tbody>${model.employers.map(row)}</tbody></table></div>
<p class="muted small">Missing an employer, or run a career site and want to send a feed instead? <a href="/about/#employers">Get in touch</a>.</p>
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, title: 'Sources and status', description: `Where Public Jobs gets its postings: ${num(model.employers.length)} public employers in southern Ontario, the status of each source and when it was last read.`, structured: [crumbs.ld] }, body) };
}

export function feedsPage(model: Model, shell: Shell, feeds: { path: string; title: string }[]): Built {
  const path = '/feeds/';
  const crumbs = breadcrumbs(model, [{ name: 'Feeds' }]);
  const groupOf = (feedPath: string) => (feedPath.startsWith('/feeds/employers/') ? 'Employers' : feedPath.startsWith('/feeds/locations/') ? 'Places' : feedPath.startsWith('/feeds/regions/') ? 'Regions' : feedPath.startsWith('/feeds/categories/') ? 'Categories' : feedPath.startsWith('/feeds/sectors/') ? 'Sectors' : 'General');
  const groups = new Map<string, { path: string; title: string }[]>();
  for (const feed of feeds) groups.set(groupOf(feed.path), [...(groups.get(groupOf(feed.path)) ?? []), feed]);
  const body = html`<div class="wrap prose-page">
${crumbs.nav}
<h1>RSS feeds</h1>
<p class="lead">Follow new postings in a feed reader, or pipe them into anything that understands RSS. Each feed carries the newest 40 postings for its page.</p>
${['General', 'Regions', 'Categories', 'Sectors', 'Places', 'Employers'].filter((name) => groups.has(name)).map((name) => html`<section><h2>${name}</h2>${linkGrid(groups.get(name)!.map((feed) => ({ name: feed.title.replace(/ · Public Jobs$/, ''), path: feed.path })), 'inline-links')}</section>`)}
</div>`;
  return { path, indexable: false, html: page(model, shell, { path, noindex: true, title: 'RSS feeds', description: 'RSS feeds of new public-sector jobs by region, place, category, sector and employer.', structured: [crumbs.ld] }, body) };
}

export function aboutPage(model: Model, shell: Shell): Built {
  const path = '/about/';
  const contact = html`<a href="${model.contactUrl}">my contact page</a>`;
  const body = html`<div class="wrap prose-page prose">
<p class="eyebrow">about</p>
<h1>About Public Jobs</h1>
<p class="lead">Public-sector jobs in Ontario are spread over a few hundred separate career sites, and none of them talk to each other. This puts them in one list.</p>
<p>Public Jobs is a side project by <a href="${model.owner.url}/">${model.owner.name}</a> (that is me, the rest of my stuff is on meshrahman.com). It lists open jobs with public employers within about five hours’ drive of Toronto, from Windsor to Ottawa and up to Sudbury and North Bay. That covers cities, regions and counties, provincial and federal agencies, hospitals and public health units, universities and colleges, plus police, transit, utilities, libraries, conservation authorities and community housing.</p>
<p><b>It is independent. It is not a government website, and no employer listed here runs it or endorses it.</b></p>
<h2 id="how">How it works</h2>
<ul>
<li>Four times a day a small program reads each employer’s public career site and notes which postings are open.</li>
<li>Each posting gets tidied up (a clean title, the place, pay, closing date and a category) so everything can be searched the same way.</li>
<li>Every posting links to the original. <b>You always apply on the employer’s own site</b>, and their posting is the final word on pay, dates and requirements.</li>
<li>When a posting disappears from the employer’s site, it disappears from here within hours.</li>
</ul>
<p>The <a href="/sources/">sources page</a> shows every employer, where its postings come from and when it was last read.</p>
<p>The longer story of why I built it, with the numbers, is <a href="${model.owner.story}">on my site</a>.</p>
<h2 id="bot">The crawler</h2>
<p>The program calls itself <code>PublicJobsBot</code>. It follows each site’s <code>robots.txt</code>, makes at most one request a second to any one site, reads only public job postings, and never signs in, fills in forms or works around a block. Where a career site says no, the employer is listed with a link to its careers page and nothing else.</p>
<h2 id="employers">For employers</h2>
<p>Listing here is free and automatic. If you work for a listed employer and want a posting fixed or removed, want the crawler to stop reading your site, or would rather send a feed of your postings, reach me through ${contact} and I will sort it out quickly. If you are a public employer in southern Ontario and you are missing, tell me where your postings live.</p>
<h2 id="corrections">Spotted a mistake?</h2>
<p>Places, categories and pay are worked out by rules, and rules get things wrong (early on it filed hospital security guards under police). If something looks off, send me the link through ${contact}.</p>
<h2 id="data">Place names</h2>
<p>Place data comes from <a href="https://www.geonames.org/" rel="noopener">GeoNames</a> (CC BY 4.0). Distances are straight lines between town centres, not driving distances.</p>
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, title: 'About', description: 'What Public Jobs is, where its postings come from, how the crawler behaves, and how employers can get in touch.' }, body) };
}

export function privacyPage(model: Model, shell: Shell): Built {
  const path = '/privacy/';
  const body = html`<div class="wrap prose-page prose">
<p class="eyebrow">privacy</p>
<h1>Privacy</h1>
<p class="lead">Short version: no accounts, no cookies, no ads and no tracking scripts.</p>
<h2>What I collect</h2>
<p>Nothing that identifies you. The site is a set of static pages. Like every website, the hosting provider (Cloudflare) keeps short-lived technical logs, things like the IP address and the page asked for, to deliver pages and stop abuse. I do not use them to profile anyone.</p>
<h2>Saved jobs and searches</h2>
<p>When you save a job or a search, or when the site remembers your last visit to mark what is new, that is stored in your own browser (local storage) and never leaves it. Clearing your browser’s site data removes it. A “copy a link to this list” link carries the saved postings inside the link itself.</p>
<h2>Location</h2>
<p>“Use my location” asks your browser for your position only when you press it, uses it once to find the nearest town, and does not store or send it anywhere.</p>
<h2>Links to employers</h2>
<p>Applying takes you to the employer’s own website, which has its own privacy policy.</p>
<h2>Contact</h2>
<p>Questions go through <a href="${model.contactUrl}">my contact page</a>.</p>
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, title: 'Privacy', description: 'Public Jobs has no accounts, cookies, ads or tracking. Saved jobs stay in your browser.' }, body) };
}

export function termsPage(model: Model, shell: Shell): Built {
  const path = '/terms/';
  const body = html`<div class="wrap prose-page prose">
<p class="eyebrow">terms</p>
<h1>Terms of use</h1>
<p class="lead">Plain-language terms for using this site.</p>
<ul>
<li><b>Independent listing.</b> Public Jobs is not a government website and is not connected to any employer listed. Employer names are only used to say where a job is.</li>
<li><b>The original posting wins.</b> Postings are collected automatically and summarised by rules, so details can be out of date or wrong. Always check pay, deadlines and requirements on the employer’s own posting before you rely on them.</li>
<li><b>No applications here.</b> This site never asks for a résumé, a fee or personal details. Anyone who does while claiming to be this site is not.</li>
<li><b>Postings belong to the employers.</b> Posting text stays the property of the employer that wrote it. It is shown here to help people find it, with a link to the source. Employers can ask for changes or removal at any time through <a href="${model.contactUrl}">my contact page</a>.</li>
<li><b>Fair use of the site.</b> Read it, link to it, use the feeds. Please do not hammer it with automated requests.</li>
<li><b>No warranty.</b> The site is provided as is, with no promise of accuracy or uptime, and as far as the law allows I am not liable for losses from relying on it.</li>
</ul>
</div>`;
  return { path, indexable: true, html: page(model, shell, { path, title: 'Terms of use', description: 'Terms for using Public Jobs, an independent listing. The employer’s original posting always wins.' }, body) };
}

export function notFoundPage(model: Model, shell: Shell): Built {
  const path = '/404.html';
  // Colour bars like a station that signed off for the night.
  const bars = ['#9a9a9e', '#b0a44e', '#5fa8a4', '#6aa05f', '#a05f9a', '#a05f5f', '#5f6aa0'];
  const body = html`<div class="wrap prose-page" data-not-found>
${raw(`<svg class="bars signal-flicker" viewBox="0 0 280 56" width="280" height="56" aria-hidden="true" shape-rendering="crispEdges">${bars.map((color, i) => `<rect x="${i * 40}" y="0" width="40" height="56" fill="${color}"/>`).join('')}</svg>`)}
<p class="eyebrow">404 · no signal</p>
<h1 data-nf-title>This page is not here.</h1>
<p class="lead" data-nf-text>It may have been a job posting that has since closed.</p>
<p class="hub-actions"><a class="btn btn-primary" href="/jobs/">Search open jobs</a> <a class="btn" href="/employers/" data-nf-employer>Browse employers</a></p>
</div>`;
  return { path, indexable: false, html: page(model, shell, { path, noindex: true, title: 'Page not found', description: 'Page not found.' }, body) };
}
