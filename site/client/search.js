// The search page: instant filtering over the downloaded index, with the state kept in the address bar.

import { BASE, friendlyDates, getSearches, localToday, paintSaved, setSearches } from './app.js';
import { renderCard } from '../shared/card.js';
import { cardFor, countFilters, decodeIndex, describe, nearestPlace, parseParams, search, toParams } from '../shared/search-core.js';

const PAGE = 30;
const root = document.querySelector('.search-page');
const form = document.getElementById('search');
const results = root.querySelector('[data-results]');
const countEl = root.querySelector('[data-count]');
const moreBtn = root.querySelector('[data-more]');
const pane = root.querySelector('[data-pane]');
const hint = root.querySelector('[data-where-hint]');
const govBtn = root.querySelector('[data-gov]');
const clearBtn = root.querySelector('[data-clear]');
const saveBtn = root.querySelector('[data-save-search]');
const filterCount = root.querySelector('[data-filter-count]');
const nearBtn = root.querySelector('[data-near-me]');
const sortSelect = document.querySelector('select[name="sort"]');
const wide = window.matchMedia('(min-width: 1100px)');

let index = null;
let state = parseParams(location.search);
let found = [];
let shown = history.state?.shown ?? PAGE;
let timer = 0;

const controls = () => [...form.elements, sortSelect].filter((el) => el && el.name);

function fillForm() {
  for (const el of controls()) {
    const value = state[el.name];
    if (el.type === 'checkbox') el.checked = !!value;
    else el.value = value ? String(value) : '';
  }
}

function readForm() {
  const params = new URLSearchParams();
  for (const el of controls()) {
    if (el.type === 'checkbox' ? el.checked : el.value.trim()) params.set(el.name, el.type === 'checkbox' ? '1' : el.value.trim());
  }
  if (state.since) params.set('since', state.since);
  return parseParams(params);
}

function render(keepShown = false) {
  if (!index) return;
  if (!keepShown) shown = PAGE;
  const outcome = search(index, state, index.today);
  found = outcome.jobs;
  const today = localToday();
  results.innerHTML = found.length
    ? `<ul class="cards">${found.slice(0, shown).map((job) => renderCard(cardFor(job, today)).replace('</h3>', job.km > 0.5 && state.km ? ` <span class="km">${Math.round(job.km)} km</span></h3>` : '</h3>')).join('')}</ul>`
    : `<p class="empty">No open jobs match. Try fewer filters, a wider distance, or <a href="${BASE}/jobs/">start again</a>.</p>`;
  moreBtn.hidden = found.length <= shown;
  moreBtn.textContent = `Show more (${(found.length - shown).toLocaleString('en-CA')} left)`;
  const label = describe(state);
  countEl.textContent = `${found.length.toLocaleString('en-CA')} ${found.length === 1 ? 'job' : 'jobs'}${label === 'All jobs' ? '' : ` · ${label}`}${state.since ? ' · new since your last visit' : ''}`;
  hint.textContent = outcome.note;
  const filters = countFilters(state);
  filterCount.textContent = String(filters);
  filterCount.hidden = filters === 0;
  govBtn.setAttribute('aria-pressed', String(state.sector === 'gov'));
  const any = toParams(state).toString() !== '';
  clearBtn.hidden = !any;
  saveBtn.hidden = !any;
  saveBtn.textContent = getSearches().some((item) => item.q === toParams({ ...state, since: '' }).toString()) ? 'Search saved' : 'Save this search';
  document.title = `${label === 'All jobs' ? 'Search public-sector jobs' : label} | Publicly Hiring`;
  friendlyDates(results);
  paintSaved(results);
  closePane();
}

function sync(keepShown = false) {
  const query = toParams(state).toString();
  history.replaceState({ shown }, '', query ? `?${query}` : location.pathname);
  render(keepShown);
}

function changed(immediate) {
  clearTimeout(timer);
  const run = () => {
    const since = state.since;
    state = readForm();
    state.since = since;
    sync();
  };
  if (immediate) run();
  else timer = setTimeout(run, 160);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  changed(true);
  form.querySelector('input:focus')?.blur();
});
form.addEventListener('input', (event) => changed(event.target.tagName === 'SELECT' || event.target.type === 'checkbox'));
sortSelect.addEventListener('change', () => changed(true));

govBtn.addEventListener('click', () => {
  form.elements.sector.value = state.sector === 'gov' ? '' : 'gov';
  changed(true);
});

clearBtn.addEventListener('click', () => {
  state = parseParams('');
  fillForm();
  sync();
});

saveBtn.addEventListener('click', () => {
  const query = toParams({ ...state, since: '' }).toString();
  const list = getSearches();
  if (!list.some((item) => item.q === query)) list.unshift({ q: query, label: describe(state), at: localToday(), seen: localToday() });
  setSearches(list);
  saveBtn.textContent = 'Search saved';
});

moreBtn.addEventListener('click', () => {
  shown += PAGE;
  history.replaceState({ shown }, '');
  const first = results.querySelectorAll('.card').length;
  render(true);
  results.querySelectorAll('.card')[first]?.querySelector('a')?.focus();
});

if ('geolocation' in navigator) {
  nearBtn.hidden = false;
  nearBtn.addEventListener('click', () => {
    hint.textContent = 'Finding the nearest town…';
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nearest = index && nearestPlace(index, position.coords.latitude, position.coords.longitude);
        if (!nearest || nearest.km > 150) {
          hint.textContent = 'You seem to be outside the area this site covers.';
          return;
        }
        form.elements.where.value = nearest.place.name;
        if (!form.elements.km.value) form.elements.km.value = '25';
        changed(true);
      },
      () => {
        hint.textContent = 'Your browser did not share a location. Type a town instead.';
      },
      { maximumAge: 600000, timeout: 8000 },
    );
  });
}

// ------------------------------------------------------------------------ reading pane (wide screens)

function closePane() {
  pane.hidden = true;
  pane.innerHTML = '';
  root.classList.remove('has-pane');
  results.querySelector('.card.selected')?.classList.remove('selected');
}

results.addEventListener('click', async (event) => {
  const link = event.target.closest?.('.card-title a');
  if (!link || !wide.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
  event.preventDefault();
  const card = link.closest('.card');
  results.querySelector('.card.selected')?.classList.remove('selected');
  card.classList.add('selected');
  root.classList.add('has-pane');
  pane.hidden = false;
  pane.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const response = await fetch(link.href);
    if (!response.ok) throw new Error(String(response.status));
    const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
    const article = doc.getElementById('job');
    if (!article) throw new Error('no posting');
    if (!card.classList.contains('selected')) return; // another card was chosen meanwhile
    article.removeAttribute('id');
    const heading = article.querySelector('h1');
    if (heading) heading.outerHTML = `<h2 class="pane-title">${heading.innerHTML}</h2>`;
    pane.innerHTML = `<p class="pane-bar"><a href="${link.getAttribute('href')}">Open full page</a><button class="linklike" type="button" data-close-pane>Close</button></p>`;
    pane.append(article);
    pane.scrollTop = 0;
    friendlyDates(pane);
    paintSaved(pane);
  } catch {
    location.href = link.href; // the posting may have just closed; let the normal page (or the 404) explain
  }
});

pane.addEventListener('click', (event) => {
  if (event.target.closest?.('[data-close-pane]')) closePane();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !pane.hidden) closePane();
});

// ----------------------------------------------------------------------------------------------- start

window.addEventListener('pagehide', () => history.replaceState({ shown, y: scrollY }, ''));

fillForm();
// Arriving with filters set: show them on a wide screen; on a phone the results come first and the count says how many are on.
if (countFilters(state) && window.matchMedia('(min-width: 700px)').matches) form.querySelector('details.filters').open = true;

fetch(root.dataset.index)
  .then((response) => {
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  })
  .then((data) => {
    index = decodeIndex(data, BASE);
    render(true);
    const y = history.state?.y;
    if (y) scrollTo(0, y);
  })
  .catch(() => {
    countEl.textContent = 'Search could not load. Showing the newest jobs; refresh to try again.';
  });
