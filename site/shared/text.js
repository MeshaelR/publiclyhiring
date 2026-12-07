// Text helpers shared by the scraper, the site generator and the browser (plain ES module, no deps).

/** Lowercase, strip accents and punctuation, collapse whitespace. "St. Catharines" → "st catharines". */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bsaint\b/g, 'st')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** URL slug: "Manager, Fleet & Roads (12-month)" → "manager-fleet-and-roads-12-month". */
export function slugify(value, maxLength = 70) {
  const slug = normalizeText(value).replace(/ /g, '-');
  if (slug.length <= maxLength) return slug;
  return slug.slice(0, maxLength).replace(/-[^-]*$/, '');
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

const STOPWORDS = new Set(
  'a an and at de des du en et for in la le les of on or the to with pour au aux'.split(' '),
);

/** Search tokens: normalised words minus stopwords, with a trailing plural "s" dropped. */
export function tokenize(value) {
  return normalizeText(value)
    .split(' ')
    .filter((word) => word && !STOPWORDS.has(word))
    .map((word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word));
}

/** Great-circle distance in kilometres. */
export function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-18" → "18 Dec 2026" (no timezone maths: the input is a calendar date). */
export function formatDate(iso, withYear = true) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}${withYear ? ' ' + m[1] : ''}`;
}

/** Whole days from one ISO date to another (b − a). */
export function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

/** "$68,468 a year", "$29.97–$31.02 an hour", "$105k–$155k" (compact). */
export function formatSalary(salary, compact = false) {
  if (!salary) return '';
  const hourly = salary.unit === 'hour';
  const fmt = (n) => {
    if (hourly) return '$' + n.toFixed(2);
    if (compact) return '$' + (n >= 1000 ? Math.round(n / 1000) + 'k' : Math.round(n));
    return '$' + Math.round(n).toLocaleString('en-CA');
  };
  const range = salary.max > salary.min ? `${fmt(salary.min)}–${fmt(salary.max)}` : fmt(salary.min);
  if (compact) return range + (hourly ? '/hr' : '');
  return range + (hourly ? ' an hour' : ' a year');
}
