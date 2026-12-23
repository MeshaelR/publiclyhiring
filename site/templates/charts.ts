// Small charts drawn as inline SVG at build time: no scripts, no chart library.

import { html, raw, type Safe } from '../html.ts';
import type { Model, SiteJob } from '../model.ts';
import type { Place } from '../../scraper/normalize/place.ts';
import { escapeHtml, formatDate } from '../shared/text.js';
import { num } from './components.ts';

const HOURS_PER_YEAR = 1820;

// -------------------------------------------------------------------------------------------- map

interface MapOptions {
  /** Places to draw. Their spread sets the map's bounds. */
  places: Place[];
  /** Regions drawn in the accent colour. */
  highlight: Set<string>;
  width?: number;
  maxRadius?: number;
  labels?: number;
  caption: Safe | string;
  label: string;
}

/**
 * Where the postings are: one circle per place, its area in proportion to the open postings there.
 * Places with no postings are drawn as faint dots so the shape of the province still shows.
 */
export function placeMap(model: Model, options: MapOptions): Safe {
  const width = options.width ?? 720;
  const pad = 26;
  const places = options.places;
  if (!places.length) return raw('');
  const lats = places.map((place) => place.lat);
  const lngs = places.map((place) => place.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const squash = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const scale = (width - pad * 2) / Math.max((maxLng - minLng) * squash, 0.01);
  const height = Math.round((maxLat - minLat) * scale + pad * 2);
  const x = (place: Place) => pad + (place.lng - minLng) * squash * scale;
  const y = (place: Place) => pad + (maxLat - place.lat) * scale;

  const counted = places.map((place) => ({ place, count: model.byPlace.get(place.id)?.length ?? 0 }));
  const max = Math.max(1, ...counted.map((entry) => entry.count));
  const radius = (count: number) => 2.5 + (options.maxRadius ?? 26) * Math.sqrt(count / max);
  const dots = counted.filter((entry) => !entry.count).map(({ place }) => `<circle class="map-dot" cx="${x(place).toFixed(1)}" cy="${y(place).toFixed(1)}" r="1.4"/>`);
  const bubbles = counted.filter((entry) => entry.count).sort((a, b) => b.count - a.count).map(({ place, count }) => {
    const hot = options.highlight.has(place.region);
    const title = `${place.name}: ${num(count)} open ${count === 1 ? 'job' : 'jobs'}`;
    return `<a href="/locations/${place.id}/" tabindex="-1"><circle class="map-bubble${hot ? ' hot' : ''}" cx="${x(place).toFixed(1)}" cy="${y(place).toFixed(1)}" r="${radius(count).toFixed(1)}"><title>${escapeHtml(title)}</title></circle></a>`;
  });

  // Label the biggest places, skipping any that would sit on top of a label already placed.
  const placed: { x: number; y: number; w: number }[] = [];
  const labels: string[] = [];
  for (const { place, count } of counted.filter((entry) => entry.count).sort((a, b) => b.count - a.count)) {
    if (labels.length >= (options.labels ?? 8)) break;
    const lx = x(place) + radius(count) + 4;
    const ly = y(place) + 4;
    const w = place.name.length * 6.6 + 34;
    if (lx + w > width) continue;
    if (placed.some((other) => Math.abs(other.y - ly) < 16 && lx < other.x + other.w && other.x < lx + w)) continue;
    placed.push({ x: lx, y: ly, w });
    labels.push(`<text class="map-label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}">${escapeHtml(place.name)} <tspan class="map-count">${num(count)}</tspan></text>`);
  }

  return html`<figure class="map">
${raw(`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(options.label)}">${dots.join('')}${bubbles.join('')}${labels.join('')}</svg>`)}
<figcaption>${options.caption}</figcaption>
</figure>`;
}

// ---------------------------------------------------------------------------------- daily activity

/** Postings opened (up) and closed (down) each day, from the event log. */
export function activityChart(model: Model): Safe {
  const days = model.activity;
  if (days.length < 5) return raw('');
  const width = 720;
  const height = 170;
  const mid = 96;
  const top = 18;
  const bottom = height - 26;
  const peak = Math.max(1, ...days.map((day) => Math.max(day.opened, day.closed)));
  const up = (mid - top) / peak;
  const down = (bottom - mid) / peak * 0.6;
  const step = width / days.length;
  const bar = Math.max(3, step * 0.62);
  const opened = days.reduce((sum, day) => sum + day.opened, 0);
  const closed = days.reduce((sum, day) => sum + day.closed, 0);
  const weekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();
  const parts: string[] = [];
  days.forEach((day, i) => {
    const cx = i * step + (step - bar) / 2;
    const weekend = weekday(day.date) === 0 || weekday(day.date) === 6;
    if (weekend) parts.push(`<rect class="act-weekend" x="${(i * step).toFixed(1)}" y="${top - 8}" width="${step.toFixed(1)}" height="${bottom - top + 8}"/>`);
    const label = `${formatDate(day.date, false)}: ${day.ran ? `${num(day.opened)} opened, ${num(day.closed)} closed` : 'not read that day'}`;
    if (!day.ran) {
      parts.push(`<g><title>${escapeHtml(label)}</title><rect class="act-none" x="${cx.toFixed(1)}" y="${mid - 1}" width="${bar.toFixed(1)}" height="2"/></g>`);
      return;
    }
    parts.push(`<g><title>${escapeHtml(label)}</title>` +
      `<rect class="act-open" x="${cx.toFixed(1)}" y="${(mid - day.opened * up).toFixed(1)}" width="${bar.toFixed(1)}" height="${Math.max(1, day.opened * up).toFixed(1)}"/>` +
      `<rect class="act-close" x="${cx.toFixed(1)}" y="${mid + 1}" width="${bar.toFixed(1)}" height="${Math.max(1, day.closed * down).toFixed(1)}"/></g>`);
  });
  parts.push(`<line class="act-axis" x1="0" x2="${width}" y1="${mid}" y2="${mid}"/>`);
  parts.push(`<text class="act-tick" x="0" y="${height - 6}">${formatDate(days[0].date, false)}</text>`);
  parts.push(`<text class="act-tick" x="${width}" y="${height - 6}" text-anchor="end">${formatDate(days.at(-1)!.date, false)}</text>`);
  parts.push(`<text class="act-key" x="0" y="12">▲ opened</text><text class="act-key closed" x="${width}" y="12" text-anchor="end">closed ▼</text>`);
  const summary = `Since ${formatDate(days[0].date)}: ${num(opened)} postings opened and ${num(closed)} closed.`;
  return html`<figure class="activity">
${raw(`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(summary)}">${parts.join('')}</svg>`)}
<figcaption>${summary} Weekends are shaded, which is roughly when nobody posts anything.</figcaption>
</figure>`;
}

// ------------------------------------------------------------------------------------------------ pay

export interface PayStats { count: number; low: number; median: number; high: number }

/** Yearly pay at the middle of each posting's range; hourly pay counts as full-time hours. */
export function payStats(jobs: SiteJob[]): PayStats | null {
  const values = jobs.filter((job) => job.salary).map((job) => {
    const s = job.salary!;
    const mid = (s.min + s.max) / 2;
    return s.unit === 'hour' ? mid * HOURS_PER_YEAR : mid;
  }).sort((a, b) => a - b);
  if (values.length < 8) return null;
  const at = (share: number) => values[Math.min(values.length - 1, Math.floor(share * values.length))];
  return { count: values.length, low: at(0.25), median: at(0.5), high: at(0.75) };
}

const money = (value: number) => `$${num(Math.round(value / 1000) * 1000)}`;

export function payBlock(jobs: SiteJob[], title: string): Safe {
  const stats = payStats(jobs);
  if (!stats) return raw('');
  return html`<section class="side-block pay-block"><h2>${title}</h2>
<p class="pay-median"><b>${money(stats.median)}</b> <span>a year, middle posting</span></p>
<p class="pay-range"><span>Middle half</span> ${money(stats.low)} to ${money(stats.high)}</p>
<p class="muted small">From ${plural(stats.count)} that show pay. Hourly pay is counted as 35 hours a week, all year.</p>
</section>`;
}

const plural = (count: number) => `${num(count)} ${count === 1 ? 'posting' : 'postings'}`;
