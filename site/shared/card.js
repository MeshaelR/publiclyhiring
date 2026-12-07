// The job card, rendered identically on the server (hub pages) and in the browser (search results).

import { JOB_TYPES } from './categories.js';
import { escapeHtml, formatDate, formatSalary } from './text.js';

const TYPE_NAMES = Object.fromEntries(JOB_TYPES.map((type) => [type.id, type.name]));

/** Short facts shown as chips, most useful first. */
export function chipsFor(job) {
  const chips = [];
  if (job.salary) chips.push({ text: formatSalary(job.salary, true), kind: 'pay', title: formatSalary(job.salary) });
  for (const type of (job.types ?? []).slice(0, 2)) if (TYPE_NAMES[type]) chips.push({ text: TYPE_NAMES[type] });
  if (job.workMode === 'hybrid') chips.push({ text: 'Hybrid' });
  if (job.workMode === 'remote') chips.push({ text: 'Remote' });
  if (job.french) chips.push({ text: 'Bilingual' });
  return chips;
}

/**
 * card: { path, title, org, place, salary, types, workMode, french, date, dateKnown, closes, isNew, closingSoon, saveKey }
 * Dates are printed as plain calendar dates; the browser script turns them into "3 days ago" where it helps.
 */
export function renderCard(card) {
  const chips = chipsFor(card)
    .map((chip) => `<li class="chip${chip.kind ? ` chip-${chip.kind}` : ''}"${chip.title ? ` title="${escapeHtml(chip.title)}"` : ''}>${escapeHtml(chip.text)}</li>`)
    .join('');
  const meta = [];
  if (card.dateKnown && card.date) meta.push(`Posted <time datetime="${card.date}" data-rel>${formatDate(card.date)}</time>`);
  if (card.closes) meta.push(`<span class="${card.closingSoon ? 'closing' : ''}">Closes <time datetime="${card.closes}" data-until>${formatDate(card.closes)}</time></span>`);
  return (
    `<li class="card" data-key="${escapeHtml(card.saveKey)}">` +
    `<h3 class="card-title"><a href="${escapeHtml(card.path)}">${escapeHtml(card.title)}</a>${card.isNew ? ' <span class="badge">New</span>' : ''}</h3>` +
    `<p class="card-org">${escapeHtml(card.org)} <span class="dot">·</span> ${escapeHtml(card.place)}</p>` +
    (chips ? `<ul class="chips">${chips}</ul>` : '') +
    (meta.length ? `<p class="card-meta">${meta.join(' <span class="dot">·</span> ')}</p>` : '') +
    `<button class="save" type="button" data-save="${escapeHtml(card.saveKey)}" data-title="${escapeHtml(card.title)}" data-org="${escapeHtml(card.org)}" aria-pressed="false"><span class="save-label">Save</span></button>` +
    `</li>`
  );
}
