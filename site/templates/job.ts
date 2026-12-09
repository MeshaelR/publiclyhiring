// The single-posting page: key facts first, the employer's own text, and a clear way to the original.

import { html, jsonLd, raw, type Safe } from '../html.ts';
import { similarJobs, type Model, type SiteJob } from '../model.ts';
import { chipsFor } from '../shared/card.js';
import { formatDate, formatSalary } from '../shared/text.js';
import { breadcrumbs, compactList, hostOf, time } from './components.ts';
import { page, type Shell } from './layout.ts';
import type { Built } from './pages.ts';

/** Below this much text a posting page is a stub: no JobPosting markup, and kept out of search results. */
export const MIN_DESCRIPTION = 200;

const SCHEMA_TYPES: Record<string, string> = {
  'full-time': 'FULL_TIME', 'part-time': 'PART_TIME', contract: 'CONTRACTOR', temporary: 'TEMPORARY',
  seasonal: 'TEMPORARY', casual: 'PER_DIEM', student: 'INTERN', volunteer: 'VOLUNTEER',
};

/** UTC offset of Toronto on a given calendar date ("-05:00" or "-04:00"). */
function torontoOffset(date: string): string {
  const noon = new Date(date + 'T17:00:00Z');
  const hour = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hourCycle: 'h23' }).format(noon));
  return hour === 13 ? '-04:00' : '-05:00';
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).replace(/[\s,;:–-]+$/, '') + '…';
}

export function jobPostingLd(model: Model, job: SiteJob, descHtml: string): Safe {
  const types = [...new Set(job.types.map((type) => SCHEMA_TYPES[type]).filter(Boolean))];
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: descHtml,
    datePosted: job.date,
    ...(job.closesAt ? { validThrough: `${job.closesAt}T23:59:59${torontoOffset(job.closesAt)}` } : {}),
    ...(types.length ? { employmentType: types.length === 1 ? types[0] : types } : {}),
    hiringOrganization: { '@type': 'Organization', name: job.employer.name, sameAs: new URL(job.employer.careersUrl).origin + '/' },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: job.place.name, addressRegion: 'ON', addressCountry: 'CA' } },
    ...(job.workMode === 'remote' ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'AdministrativeArea', name: 'Ontario, Canada' } } : {}),
    ...(job.salary
      ? {
          baseSalary: {
            '@type': 'MonetaryAmount', currency: 'CAD',
            value: {
              '@type': 'QuantitativeValue', unitText: job.salary.unit === 'hour' ? 'HOUR' : 'YEAR',
              ...(job.salary.max > job.salary.min ? { minValue: job.salary.min, maxValue: job.salary.max } : { value: job.salary.min }),
            },
          },
        }
      : {}),
    identifier: { '@type': 'PropertyValue', name: job.employer.name, value: job.reqId ?? job.sourceId },
    directApply: false,
    url: model.siteUrl + job.path,
  };
  return jsonLd(data);
}

export function jobPage(model: Model, shell: Shell, job: SiteJob): Built {
  const desc = model.readDesc(job);
  const employer = job.employer;
  const org = employer.short ?? employer.name;
  const host = hostOf(job.url);
  const full = job.descLen >= MIN_DESCRIPTION && desc.length > 0;
  const crumbs = breadcrumbs(model, [{ name: 'Employers', path: '/employers/' }, { name: employer.name, path: `/employers/${employer.id}/` }, { name: job.title }]);
  const categoryName = model.categories.find((category) => category.id === job.category)?.name ?? '';
  const typeNames = job.types.map((type) => model.jobTypes.find((item) => item.id === type)?.name).filter(Boolean).join(', ');
  const saveKey = `${job.employerId}/${job.key}`;

  const facts: [string, Safe | string][] = [];
  if (job.salary) facts.push(['Pay', html`${formatSalary(job.salary)}${job.salary.unit === 'hour' ? html` <span class="muted">(about $${Math.round(job.salary.annualMin / 1000)}k a year full-time)</span>` : ''}`]);
  if (typeNames) facts.push(['Job type', typeNames]);
  facts.push(['Location', html`<a href="/locations/${job.place.id}/">${job.place.name}</a>${job.workMode === 'hybrid' ? ' · hybrid' : job.workMode === 'remote' ? ' · remote' : ''}`]);
  if (job.closesAt) facts.push(['Closes', html`${time(job.closesAt, 'data-until')}`]);
  if (job.dateKnown) facts.push(['Posted', html`${time(job.date, 'data-rel')}`]);
  if (job.category !== 'other') facts.push(['Category', html`<a href="/categories/${job.category}/">${categoryName}</a>`]);
  if (job.french) facts.push(['Language', 'French or bilingual']);
  if (job.reqId) facts.push(['Posting ID', job.reqId]);

  const sameEmployer = (model.byEmployer.get(employer.id) ?? []).filter((other) => other !== job).slice(0, 6);
  const similar = similarJobs(model, job, 6);
  const samePlace = (model.byPlace.get(job.placeId) ?? []).length;

  const body = html`<div class="wrap job-page">
${crumbs.nav}
<div class="job-layout">
<article class="job" id="job" data-key="${saveKey}">
<header class="job-head">
<h1>${job.title}</h1>
<p class="job-org"><a href="/employers/${employer.id}/">${employer.name}</a> <span class="dot">·</span> ${job.place.name}</p>
<ul class="chips">${chipsFor(job).map((chip: { text: string; kind?: string }) => html`<li class="chip${chip.kind ? ` chip-${chip.kind}` : ''}">${chip.text}</li>`)}${job.closingSoon ? html`<li><span class="stamp">closing soon</span></li>` : ''}</ul>
<p class="job-actions">
<a class="btn btn-primary apply" href="${job.url}" rel="noopener nofollow">Apply on ${host}</a>
<button class="btn save" type="button" data-save="${saveKey}" data-title="${job.title}" data-org="${org}" aria-pressed="false"><span class="save-label">Save</span></button>
${job.closesAt ? html`<button class="btn" type="button" data-ics="${job.closesAt}" data-ics-title="${`Closes: ${job.title} (${org})`}" data-ics-url="${model.siteUrl + job.path}" hidden>Add closing date to calendar</button>` : ''}
</p>
</header>
<dl class="facts">${facts.map(([label, value]) => html`<div${label === 'Pay' ? raw(' class="fact-pay"') : ''}><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>
${full
    ? html`<section class="desc prose"><h2 class="desc-title">About this job</h2>${raw(desc)}</section>`
    : html`<section class="desc"><h2 class="desc-title">About this job</h2><p class="notice">${job.excerpt ? html`${job.excerpt} ` : ''}The full posting is on the employer’s site.</p></section>`}
<footer class="job-foot">
<p><a class="btn btn-primary apply" href="${job.url}" rel="noopener nofollow">Read the original and apply on ${host}</a></p>
<p class="muted small">Collected from ${employer.name}’s career site${job.checked ? html`, last read ${formatDate(job.checked)}` : ''}. You apply on the employer’s own site, and its posting is the final word on pay, dates and requirements. <a href="/about/#corrections">Report a problem</a>.</p>
</footer>
</article>
<aside class="job-side">
${similar.length ? html`<section class="side-block"><h2>Similar jobs nearby</h2>${compactListWithOrg(similar)}</section>` : ''}
${sameEmployer.length ? html`<section class="side-block"><h2>More at ${org}</h2>${compactList(sameEmployer)}<p><a href="/employers/${employer.id}/">All ${org} jobs</a></p></section>` : ''}
<section class="side-block"><h2>Keep looking</h2><ul class="side-links">
<li><a href="/locations/${job.place.id}/">Public-sector jobs in ${job.place.name}</a> <span class="count">${samePlace}</span></li>
${job.category !== 'other' ? html`<li><a href="/categories/${job.category}/">${categoryName} jobs</a> <span class="count">${(model.byCategory.get(job.category) ?? []).length}</span></li>` : ''}
<li><a href="/sectors/${employer.sector}/">${model.sectors.find((sector) => sector.id === employer.sector)?.name ?? 'This sector'}</a></li>
</ul></section>
</aside>
</div>
</div>
<div class="apply-bar" data-apply-bar><span class="apply-bar-title">${job.title}</span><a class="btn btn-primary" href="${job.url}" rel="noopener nofollow">Apply</a></div>`;

  const bits = [
    `${employer.name} is hiring in ${job.place.name}, Ontario`,
    job.salary ? formatSalary(job.salary) : '',
    job.closesAt ? `closes ${formatDate(job.closesAt)}` : '',
  ].filter(Boolean).join(' · ');
  const description = clip(`${bits}. ${job.excerpt}`.trim(), 165);
  // Several postings with the same title at one employer (a hospital's nurses) each need a page title of their own.
  const twin = (model.byEmployer.get(employer.id) ?? []).some((other) => other !== job && other.title === job.title && other.placeId === job.placeId);
  const titleBits = [
    twin ? `posting ${job.reqId ?? job.sourceId}` : '',
    job.salary ? formatSalary(job.salary, true) : '',
    job.closesAt ? `closes ${formatDate(job.closesAt, false)}` : '',
  ].filter(Boolean).join(', ');

  return {
    path: job.path,
    indexable: full,
    lastmod: job.checked && job.checked > job.firstSeen ? job.checked : job.firstSeen,
    html: page(model, shell, {
      path: job.path,
      title: clip(`${job.title} · ${org}, ${job.place.name}${titleBits ? ` (${titleBits})` : ''}`, 110),
      description,
      noindex: !full,
      ogType: 'article',
      structured: [crumbs.ld, ...(full ? [jobPostingLd(model, job, desc)] : [])],
      bodyClass: 'is-job',
    }, body),
  };
}

function compactListWithOrg(jobs: SiteJob[]): Safe {
  return html`<ul class="compact">${jobs.map((job) => html`<li><a href="${job.path}">${job.title}</a> <span class="muted">${job.employer.short ?? job.employer.name}, ${job.place.name}</span></li>`)}</ul>`;
}
