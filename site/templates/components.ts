// Building blocks shared by the page templates.

import { html, jsonLd, raw, type Safe } from '../html.ts';
import type { Model, SiteJob } from '../model.ts';
import { renderCard } from '../shared/card.js';
import { formatDate } from '../shared/text.js';

export const plural = (count: number, one: string, many = one + 's') => `${count.toLocaleString('en-CA')} ${count === 1 ? one : many}`;
export const num = (count: number) => count.toLocaleString('en-CA');

export function card(job: SiteJob): Safe {
  return raw(renderCard({
    path: job.path, title: job.title, org: job.employer.short ?? job.employer.name, place: job.place.name, salary: job.salary, types: job.types,
    workMode: job.workMode, french: job.french, date: job.date, dateKnown: job.dateKnown, closes: job.closesAt, isNew: job.isNew,
    closingSoon: job.closingSoon, saveKey: `${job.employerId}/${job.key}`,
  }));
}

export function cards(jobs: SiteJob[], limit = jobs.length): Safe {
  return html`<ul class="cards">${jobs.slice(0, limit).map(card)}</ul>`;
}

/** Title-and-place links for long tails (keeps every posting one click from its employer page). */
export function compactList(jobs: SiteJob[]): Safe {
  return html`<ul class="compact">${jobs.map((job) => html`<li><a href="${job.path}">${job.title}</a> <span class="muted">${job.place.name}</span></li>`)}</ul>`;
}

export interface Crumb { name: string; path?: string }

export function breadcrumbs(model: Model, trail: Crumb[]): { nav: Safe; ld: Safe } {
  const items = [{ name: 'Home', path: '/' }, ...trail];
  const nav = html`<nav class="crumbs" aria-label="Breadcrumb"><ol>${items.map((item, index) =>
    index < items.length - 1 && item.path ? html`<li><a href="${item.path}">${item.name}</a></li>` : html`<li aria-current="page">${item.name}</li>`)}</ol></nav>`;
  const ld = jsonLd({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem', position: index + 1, name: item.name, ...(item.path && index < items.length - 1 ? { item: model.siteUrl + item.path } : {}),
    })),
  });
  return { nav, ld };
}

export interface LinkCount { name: string; path: string; count?: number }

export function linkGrid(links: LinkCount[], className = 'link-grid'): Safe {
  return html`<ul class="${className}">${links.map((link) => html`<li><a href="${link.path}">${link.name}</a>${link.count !== undefined ? html` <span class="count">${num(link.count)}</span>` : ''}</li>`)}</ul>`;
}

export const time = (iso: string | null | undefined, attr = '') => (iso ? html`<time datetime="${iso}"${raw(attr ? ' ' + attr : '')}>${formatDate(iso)}</time>` : '');

/** "7 Dec 2026, 10:15 a.m." in Toronto time, from a UTC timestamp. */
export function torontoDateTime(iso: string | null): string {
  if (!iso) return 'not yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'not yet';
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('day')} ${get('month').replace('.', '')} ${get('year')}, ${get('hour')}:${get('minute')} ${get('dayPeriod').toLowerCase()}`;
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return 'the employer’s site';
  }
};
