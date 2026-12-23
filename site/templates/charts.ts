// Small charts drawn as inline SVG at build time: no scripts, no chart library.

import { html, raw, type Safe } from '../html.ts';
import type { Model, SiteJob } from '../model.ts';
import type { Place } from '../../scraper/normalize/place.ts';
import { escapeHtml, formatDate } from '../shared/text.js';
import { num } from './components.ts';

const HOURS_PER_YEAR = 1820;

// -------------------------------------------------------------------------------------------- map

/** Rough outlines of the lakes, [longitude, latitude], only for orientation. Shores are simplified on purpose. */
const LAKES: { name: string; at: [number, number]; shore: [number, number][] }[] = [
  {
    name: 'Lake Ontario', at: [-78.45, 43.62],
    shore: [[-79.84, 43.29], [-79.8, 43.32], [-79.67, 43.44], [-79.58, 43.55], [-79.48, 43.62], [-79.38, 43.635], [-79.24, 43.7], [-79.12, 43.79],
      [-79.08, 43.81], [-78.94, 43.86], [-78.83, 43.87], [-78.29, 43.95], [-78.17, 43.95], [-77.74, 44.03], [-77.35, 43.95], [-77.15, 43.84],
      [-76.85, 43.95], [-76.48, 44.22], [-76.33, 44.13], [-76.51, 43.46], [-76.98, 43.27], [-77.6, 43.26], [-78.72, 43.34], [-79.07, 43.26],
      [-79.27, 43.2], [-79.56, 43.2], [-79.73, 43.24]],
  },
  {
    name: 'Lake Erie', at: [-81.2, 42.3],
    shore: [[-83.15, 42.05], [-83.11, 42.1], [-82.74, 42.03], [-82.5, 41.98], [-82.46, 42.09], [-81.85, 42.27], [-81.21, 42.66], [-80.8, 42.64],
      [-80.45, 42.62], [-80.2, 42.78], [-79.6, 42.85], [-79.25, 42.88], [-78.92, 42.9], [-78.88, 42.88], [-79.33, 42.48], [-80.09, 42.13], [-81.69, 41.5],
      [-83.45, 41.7], [-83.38, 41.92]],
  },
  {
    name: 'Lake Huron', at: [-82.3, 44.4],
    shore: [[-82.42, 43.0], [-82.1, 43.2], [-81.76, 43.31], [-81.71, 43.74], [-81.64, 44.18], [-81.37, 44.5], [-81.27, 44.63], [-81.28, 44.73],
      [-81.45, 44.95], [-81.66, 45.25], [-81.25, 44.99], [-81.14, 44.74], [-80.94, 44.57], [-80.6, 44.6], [-80.22, 44.5], [-80.02, 44.52],
      [-79.93, 44.77], [-80.03, 45.34], [-80.55, 45.77], [-81.51, 45.97], [-82.6, 46.15], [-84.5, 46.2], [-84.5, 43.0]],
  },
];

interface MapOptions {
  /** Places to draw. Their spread sets the map's bounds. */
  places: Place[];
  /** Regions drawn in the accent colour. */
  highlight: Set<string>;
  /** Faint places outside the highlighted regions, for context (defaults to the places drawn). */
  context?: Place[];
  width?: number;
  maxRadius?: number;
  labels?: number;
  caption: Safe | string;
  label: string;
}

/** A closed shape through the points, with the corners rounded off (Catmull-Rom turned into Bézier curves). */
function smoothClosedPath(points: [number, number][]): string {
  const n = points.length;
  const at = (i: number) => points[(i + n) % n];
  const f = (value: number) => value.toFixed(1);
  let d = `M${f(points[0][0])},${f(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return d + 'Z';
}

/**
 * Where the postings are: one circle per place, its area in proportion to the open postings there.
 * Places with no postings are drawn as faint dots so the shape of the province still shows.
 */
export function placeMap(model: Model, options: MapOptions): Safe {
  const width = options.width ?? 720;
  const pad = 26;
  const counted = options.places.map((place) => ({ place, count: model.byPlace.get(place.id)?.length ?? 0 })).filter((entry) => entry.count);
  if (!counted.length) return raw('');
  // Bounds come from the places with postings, so a lone empty township far away does not shrink the map.
  const lats = counted.map((entry) => entry.place.lat);
  const lngs = counted.map((entry) => entry.place.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const squash = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const scale = (width - pad * 2) / Math.max((maxLng - minLng) * squash, 0.01);
  const height = Math.round((maxLat - minLat) * scale + pad * 2);
  const px = (lng: number) => pad + (lng - minLng) * squash * scale;
  const py = (lat: number) => pad + (maxLat - lat) * scale;
  const x = (place: Place) => px(place.lng);
  const y = (place: Place) => py(place.lat);
  const inside = (place: Place) => x(place) >= 0 && x(place) <= width && y(place) >= 0 && y(place) <= height;

  const max = Math.max(1, ...counted.map((entry) => entry.count));
  const radius = (count: number) => 2.5 + (options.maxRadius ?? 26) * Math.sqrt(count / max);
  const lakes = LAKES.map((lake) => {
    const points = smoothClosedPath(lake.shore.map(([lng, lat]) => [px(lng), py(lat)]));
    const [lx, ly] = [px(lake.at[0]), py(lake.at[1])];
    const label = lx > 40 && lx < width - 40 && ly > 20 && ly < height - 10 ? `<text class="map-lake-name" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle">${lake.name}</text>` : '';
    return `<path class="map-lake" d="${points}"/>${label}`;
  });
  const dots = (options.context ?? options.places).filter((place) => !model.byPlace.has(place.id) && inside(place))
    .map((place) => `<circle class="map-dot" cx="${x(place).toFixed(1)}" cy="${y(place).toFixed(1)}" r="1.4"/>`);
  const bubbles = [...counted].sort((a, b) => b.count - a.count).map(({ place, count }) => {
    const hot = options.highlight.has(place.region);
    const title = `${place.name}: ${num(count)} open ${count === 1 ? 'job' : 'jobs'}`;
    return `<a href="/locations/${place.id}/" tabindex="-1"><circle class="map-bubble${hot ? ' hot' : ''}" cx="${x(place).toFixed(1)}" cy="${y(place).toFixed(1)}" r="${radius(count).toFixed(1)}"><title>${escapeHtml(title)}</title></circle></a>`;
  });

  // Label the biggest places, skipping any that would sit on top of a label already placed.
  const placed: { x: number; y: number; w: number }[] = [];
  const labels: string[] = [];
  for (const { place, count } of [...counted].sort((a, b) => b.count - a.count)) {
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
${raw(`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(options.label)}">${lakes.join('')}${dots.join('')}${bubbles.join('')}${labels.join('')}</svg>`)}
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
