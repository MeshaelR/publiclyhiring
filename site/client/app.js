// Runs on every page: friendly dates, saved jobs, small list filters, "new since your last visit".
// Everything personal stays in this browser's local storage; nothing is sent anywhere.

/** The path the site sits under: '' at the root of a domain, '/publiclyhiring' on a GitHub Pages project site. */
export const BASE = document.documentElement.dataset.base ?? '';

const SAVED_KEY = 'ph:saved';
const SEARCHES_KEY = 'ph:searches';

export const store = {
  read(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null');
      return value ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false; // private mode or storage full: the feature quietly does nothing
    }
  },
};

/** Today's calendar date where the reader is (YYYY-MM-DD). */
export function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const dayDiff = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);

/** Turn printed dates into "3 days ago" / "in 5 days" where that is easier to read; the date stays in the tooltip. */
export function friendlyDates(root = document) {
  const today = localToday();
  for (const el of root.querySelectorAll('time[data-rel], time[data-until]')) {
    const iso = el.getAttribute('datetime');
    if (!iso || el.dataset.done) continue;
    el.dataset.done = '1';
    const full = el.textContent;
    let text = '';
    if (el.hasAttribute('data-rel')) {
      const ago = dayDiff(iso, today);
      if (ago <= 0) text = 'today';
      else if (ago === 1) text = 'yesterday';
      else if (ago <= 14) text = `${ago} days ago`;
    } else {
      const left = dayDiff(today, iso);
      if (left < 0) continue;
      if (left === 0) text = 'today';
      else if (left === 1) text = 'tomorrow';
      else if (left <= 14) text = `in ${left} days (${full.replace(/ \d{4}$/, '')})`;
    }
    if (text) {
      el.title = full;
      el.textContent = text;
    }
  }
}

// ------------------------------------------------------------------------------------------ saved jobs

export const getSaved = () => store.read(SAVED_KEY, []).filter((item) => item && typeof item.k === 'string');
export const getSearches = () => store.read(SEARCHES_KEY, []).filter((item) => item && typeof item.q === 'string');
export const setSearches = (list) => store.write(SEARCHES_KEY, list.slice(0, 30));

export function setSaved(list) {
  const ok = store.write(SAVED_KEY, list.slice(0, 300));
  paintSaved();
  return ok;
}

export function toggleSaved(key, title, org) {
  const saved = getSaved();
  const at = saved.findIndex((item) => item.k === key);
  if (at >= 0) saved.splice(at, 1);
  else saved.unshift({ k: key, t: title, o: org, at: localToday() });
  setSaved(saved);
  return at < 0;
}

/** Make every Save button and the header counter match what is stored. */
export function paintSaved(root = document) {
  const keys = new Set(getSaved().map((item) => item.k));
  for (const button of root.querySelectorAll('[data-save]')) {
    const on = keys.has(button.dataset.save);
    button.setAttribute('aria-pressed', String(on));
    const label = button.querySelector('.save-label');
    if (label) label.textContent = on ? 'Saved' : 'Save';
    button.setAttribute('aria-label', `${on ? 'Remove from saved' : 'Save'}: ${button.dataset.title ?? 'this job'}`);
  }
  for (const counter of document.querySelectorAll('[data-saved-count]')) {
    counter.textContent = String(keys.size);
    counter.hidden = keys.size === 0;
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest?.('[data-save]');
  if (!button) return;
  event.preventDefault();
  toggleSaved(button.dataset.save, button.dataset.title ?? '', button.dataset.org ?? '');
});

window.addEventListener('storage', (event) => {
  if (event.key === SAVED_KEY) paintSaved();
});

// --------------------------------------------------------------------------------- small page helpers

/** Type-to-filter for long lists: <input data-filter-list="#id"> hides children whose data-text has no match. */
function listFilters() {
  for (const input of document.querySelectorAll('input[data-filter-list]')) {
    const target = document.querySelector(input.dataset.filterList);
    if (!target) continue;
    input.addEventListener('input', () => {
      const needle = input.value.trim().toLowerCase();
      for (const item of target.querySelectorAll('[data-text]')) item.hidden = !!needle && !item.dataset.text.includes(needle);
      for (const group of target.querySelectorAll('.dir-group')) group.hidden = !group.querySelector('[data-text]:not([hidden])');
    });
  }
}

/** Remember the last day this browser visited, so "new since your last visit" has something to compare with. */
export function lastVisit() {
  const today = localToday();
  const visit = store.read('ph:visit', null) ?? {};
  if (visit.last !== today) {
    visit.prev = visit.last ?? null;
    visit.last = today;
    store.write('ph:visit', visit);
  }
  return visit.prev && visit.prev < today ? visit.prev : null;
}

function sinceLastVisit(prev) {
  const item = document.querySelector('[data-since]');
  if (!item || !prev) return;
  let added = {};
  try {
    added = JSON.parse(item.dataset.added ?? '{}');
  } catch {
    return;
  }
  const count = Object.entries(added).reduce((sum, [day, n]) => (day >= prev ? sum + n : sum), 0);
  if (!count) return;
  item.querySelector('a').href = `${BASE}/jobs/?since=${prev}`;
  item.querySelector('[data-since-count]').textContent = String(count);
  item.hidden = false;
}

/** A missing page under /jobs/ is nearly always a posting that has closed: say so, and point somewhere useful. */
function closedPosting() {
  const box = document.querySelector('[data-not-found]');
  const path = location.pathname.startsWith(BASE + '/') ? location.pathname.slice(BASE.length) : location.pathname;
  const match = /^\/jobs\/([a-z0-9-]+)\/[^/]+\/?$/.exec(path);
  if (!box || !match) return;
  box.querySelector('[data-nf-title]').textContent = 'This posting has closed';
  box.querySelector('[data-nf-text]').textContent = 'The employer took this job down, so it is gone from here too. Here is where to look next.';
  const link = box.querySelector('[data-nf-employer]');
  link.href = `${BASE}/employers/${match[1]}/`;
  link.textContent = 'More jobs from this employer';
  const saved = getSaved();
  const key = path.replace(/^\/jobs\//, '').replace(/\/$/, '');
  if (saved.some((item) => item.k === key)) setSaved(saved.filter((item) => item.k !== key));
}

/** "Add closing date to calendar": a one-event calendar file made on the spot. */
function calendarButtons() {
  for (const button of document.querySelectorAll('[data-ics]')) {
    button.hidden = false;
    button.addEventListener('click', () => {
      const day = button.dataset.ics.replace(/-/g, '');
      const next = new Date(Date.parse(button.dataset.ics + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10).replace(/-/g, '');
      const esc = (text) => String(text).replace(/[\\;,]/g, (ch) => '\\' + ch).replace(/\n/g, '\\n');
      const lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Public Jobs//EN', 'BEGIN:VEVENT',
        `UID:${day}-${Math.random().toString(36).slice(2)}@publicjobs.meshrahman.com`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`,
        `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${esc(button.dataset.icsTitle)}`, `URL:${button.dataset.icsUrl}`,
        `DESCRIPTION:${esc(button.dataset.icsUrl)}`, 'END:VEVENT', 'END:VCALENDAR',
      ];
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
      link.download = 'closing-date.ics';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
  }
}

/** Phones: the Apply bar appears once the first Apply button has scrolled away. */
function applyBar() {
  const bar = document.querySelector('[data-apply-bar]');
  const first = document.querySelector('.job-head .apply');
  if (!bar || !first || !('IntersectionObserver' in window)) return;
  new IntersectionObserver(([entry]) => bar.classList.toggle('show', !entry.isIntersecting && entry.boundingClientRect.top < 0)).observe(first);
}

/**
 * The dial-up honesty line from the meshrahman.com footer: this page's real weight, measured in this browser,
 * priced in 56k modem seconds. The numbers are real or the line stays hidden.
 */
function dialUp() {
  const box = document.querySelector('[data-dialup]');
  if (!box || !('performance' in window) || !performance.getEntriesByType) return;
  const measure = () => {
    const nav = performance.getEntriesByType('navigation')[0];
    const bytes = (nav?.transferSize ?? 0) + performance.getEntriesByType('resource').reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
    let line;
    if (!bytes) line = 'this copy came from your cache, 0 KB moved';
    else {
      const kb = Math.max(1, Math.round(bytes / 1024));
      const secs = Math.max(1, Math.round((bytes * 8) / 56000));
      const eta = secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} min` : `${secs} s`;
      const took = nav && nav.duration > 0 ? (nav.duration < 100 ? 'under 0.1 s' : `${(nav.duration / 1000).toFixed(1)} s`) : '';
      line = `this page: ${kb} KB · 56k would have needed ${eta}${took ? ` · you got it in ${took}` : ''}`;
    }
    box.querySelector('[data-dialup-line]').textContent = line;
    box.hidden = false;
  };
  if (document.readyState === 'complete') setTimeout(measure, 0);
  else addEventListener('load', () => setTimeout(measure, 0), { once: true });
}

friendlyDates();
paintSaved();
listFilters();
sinceLastVisit(lastVisit());
closedPosting();
calendarButtons();
applyBar();
dialUp();
