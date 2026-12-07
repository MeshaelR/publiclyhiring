import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { matchRows, parseDetail, parseList } from '../scraper/adapters/talentnest.ts';

const fixture = (name: string) => readFileSync(new URL(`../scraper/fixtures/${name}`, import.meta.url), 'utf8');
const BASE = 'https://mearie.talentnest.com';

test('talentnest: shared board list', () => {
  const { rows, pages } = parseList(fixture('talentnest-list.html'), BASE);
  assert.equal(pages, 2);
  assert.equal(rows.length, 10);
  const first = rows[0];
  assert.equal(first.unit, 'Enova Power Corp.');
  assert.equal(first.job.sourceId, '246961');
  assert.equal(first.job.url, `${BASE}/en/posting/246961`);
  assert.equal(first.job.title, 'Fleet Technician');
  assert.equal(first.job.locationRaw, 'Kitchener, Ontario');
  assert.equal(first.job.salaryRaw, '$35.22 to $49.61 per hour');
  assert.equal(first.job.partial, true);
  assert.throws(() => parseList('<html><body><h1>Sign in</h1></body></html>', BASE), /job-list/);
});

test('talentnest: picking one employer out of the board', () => {
  const { rows } = parseList(fixture('talentnest-list.html'), BASE);
  assert.equal(matchRows(rows, undefined).length, 10);
  // Found through the business-unit cell.
  const niagara = matchRows(rows, 'Niagara Peninsula Energy');
  assert.equal(niagara.length, 1);
  assert.equal(niagara[0].department, 'Niagara Peninsula Energy Inc.');
  // Spans two units ("2 Business Units", "2 Locations"): found through the "Employer | Title" heading.
  const elexicon = matchRows(rows, ['Elexicon']);
  assert.equal(elexicon.length, 1);
  assert.equal(elexicon[0].sourceId, '246569');
  assert.equal(elexicon[0].title, 'Powerline Technician Apprentice (1 Ajax and 1 Whitby Opening)');
  assert.equal(elexicon[0].locationRaw, undefined);
  assert.equal(elexicon[0].department, undefined);
  assert.equal(matchRows(rows, 'No Such Utility').length, 0);
});

test('talentnest: posting page', () => {
  const listed = matchRows(parseList(fixture('talentnest-list.html'), BASE).rows, 'Elexicon')[0];
  const job = parseDetail(fixture('talentnest-detail.html'), listed);
  assert.equal(job.partial, false);
  assert.equal(job.postedAt, '2026-11-24');
  assert.equal(job.closesAt, '2026-12-08');
  assert.equal(job.salaryRaw, '$33.50 to $55.84 per hour');
  assert.match(job.descriptionHtml!, /DUTIES &amp; RESPONSIBILITIES/);
  assert.throws(() => parseDetail('<html><body><h1>Posting not found</h1></body></html>', listed), /rich-text-doc/);
});
