// The Saved page: saved jobs (checked against what is still open) and saved searches (with new-job counts).

import { BASE, friendlyDates, getSaved, getSearches, localToday, paintSaved, setSaved, setSearches } from './app.js';
import { renderCard } from '../shared/card.js';
import { cardFor, decodeIndex, parseParams, search } from '../shared/search-core.js';
import { escapeHtml } from '../shared/text.js';

const root = document.querySelector('[data-saved-page]');
const jobsBox = root.querySelector('[data-saved-jobs]');
const searchesBox = root.querySelector('[data-saved-searches]');
const shareBtn = root.querySelector('[data-share-saved]');
let index = null;

/** A shared link carries the saved keys after the "#": add them to this browser's list, then tidy the address. */
function importShared() {
  const match = /^#jobs=(.+)$/.exec(location.hash);
  if (!match) return;
  const saved = getSaved();
  const have = new Set(saved.map((item) => item.k));
  for (const key of decodeURIComponent(match[1]).split(',')) {
    if (/^[a-z0-9-]+\/[a-z0-9-]+$/.test(key) && !have.has(key)) saved.push({ k: key, t: '', o: '', at: localToday() });
  }
  setSaved(saved);
  history.replaceState(null, '', location.pathname);
}

function renderJobs() {
  const saved = getSaved();
  shareBtn.hidden = saved.length === 0;
  if (!saved.length) {
    jobsBox.innerHTML = '<p class="empty">No saved jobs yet. Use the Save button on any posting.</p>';
    return;
  }
  const byKey = new Map((index?.jobs ?? []).map((job) => [job.key, job]));
  const today = localToday();
  const open = [];
  const gone = [];
  for (const item of saved) (byKey.has(item.k) || !index ? open : gone).push(item);
  let html = '<ul class="cards">';
  for (const item of open) {
    const job = byKey.get(item.k);
    html += job
      ? renderCard(cardFor(job, today))
      : `<li class="card" data-key="${escapeHtml(item.k)}"><h3 class="card-title"><a href="${BASE}/jobs/${escapeHtml(item.k)}/">${escapeHtml(item.t || 'Saved posting')}</a></h3><p class="card-org">${escapeHtml(item.o)}</p></li>`;
  }
  html += '</ul>';
  if (gone.length) {
    html += `<h3>No longer open</h3><ul class="compact">${gone.map((item) => `<li>${escapeHtml(item.t || item.k)} <span class="muted">${escapeHtml(item.o)}</span> <button class="linklike" type="button" data-forget="${escapeHtml(item.k)}">Remove</button></li>`).join('')}</ul><p><button class="btn btn-small" type="button" data-forget-all>Remove all closed postings</button></p>`;
  }
  jobsBox.innerHTML = html;
  friendlyDates(jobsBox);
  paintSaved(jobsBox);
}

function renderSearches() {
  const list = getSearches();
  if (!list.length) {
    searchesBox.innerHTML = '<p class="empty">No saved searches yet. Run a search and choose “Save this search”.</p>';
    return;
  }
  searchesBox.innerHTML = `<ul class="saved-searches">${list.map((item, at) => {
    const state = parseParams(item.q);
    let fresh = 0;
    if (index && item.seen) fresh = search(index, { ...state, since: item.seen }).jobs.length;
    const total = index ? search(index, state).jobs.length : null;
    return `<li><a href="${BASE}/jobs/?${escapeHtml(item.q)}" data-seen="${at}">${escapeHtml(item.label || 'Search')}</a>${total === null ? '' : ` <span class="count">${total}</span>`}${fresh ? ` <a class="badge" href="/jobs/?${escapeHtml(item.q)}&amp;since=${escapeHtml(item.seen)}" data-seen="${at}">${fresh} new</a>` : ''} <button class="linklike" type="button" data-drop="${at}">Remove</button></li>`;
  }).join('')}</ul>`;
}

root.addEventListener('click', (event) => {
  const target = event.target;
  if (target.closest('[data-forget]')) setSaved(getSaved().filter((item) => item.k !== target.closest('[data-forget]').dataset.forget));
  else if (target.closest('[data-forget-all]')) {
    const openKeys = new Set(index.jobs.map((job) => job.key));
    setSaved(getSaved().filter((item) => openKeys.has(item.k)));
  } else if (target.closest('[data-drop]')) {
    const list = getSearches();
    list.splice(Number(target.closest('[data-drop]').dataset.drop), 1);
    setSearches(list);
    renderSearches();
    return;
  } else if (target.closest('[data-seen]')) {
    // Following a saved search marks it as seen today, so "new" counts from now on.
    const list = getSearches();
    const item = list[Number(target.closest('[data-seen]').dataset.seen)];
    if (item) item.seen = localToday();
    setSearches(list);
    return;
  } else if (target.closest('[data-save]')) {
    setTimeout(renderJobs, 0);
    return;
  } else return;
  renderJobs();
});

shareBtn.addEventListener('click', async () => {
  const link = `${location.origin}${BASE}/saved/#jobs=${getSaved().map((item) => item.k).join(',')}`;
  try {
    await navigator.clipboard.writeText(link);
    shareBtn.textContent = 'Link copied';
  } catch {
    prompt('Copy this link:', link);
  }
});

importShared();
renderJobs();
renderSearches();

fetch(root.dataset.index)
  .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
  .then((data) => {
    index = decodeIndex(data, BASE);
    // Fill in titles for postings that arrived through a shared link.
    const byKey = new Map(index.jobs.map((job) => [job.key, job]));
    const saved = getSaved();
    let touched = false;
    for (const item of saved) {
      const job = byKey.get(item.k);
      if (job && !item.t) {
        item.t = job.title;
        item.o = job.employer.short;
        touched = true;
      }
    }
    if (touched) setSaved(saved);
    renderJobs();
    renderSearches();
  })
  .catch(() => {});
