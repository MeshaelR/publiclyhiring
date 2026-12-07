// TalentNest career boards. The MEARIE Group board (mearie.talentnest.com) is shared by many Ontario electricity
// utilities: one server-rendered list (20 a page) where each row names its business unit, and one page per posting.
// An employer's postings are picked out by name, from the business-unit cell or, when a posting spans several
// units ("2 Business Units"), from the "Employer | Title" heading.
//
// params: { base: "https://mearie.talentnest.com", match?: "Elexicon" | ["Kingston Hydro", "Utilities Kingston"] }

import { parseDate } from '../normalize/dates.ts';
import type { Adapter, AdapterContext, RawJob } from '../types.ts';
import { clean, loadHtml, structureChanged } from './util.ts';

export interface BoardRow { job: RawJob; unit: string; heading: string }

export function parseList(html: string, base: string): { rows: BoardRow[]; pages: number } {
  const $ = loadHtml(html);
  if (!$('.job-list').length) structureChanged('talentnest: list page has no job-list block');
  const rows: BoardRow[] = [];
  $('.job-list .job-row[id^="job-"]').each((_, node) => {
    const row = $(node);
    const sourceId = (row.attr('id') ?? '').replace('job-', '');
    const heading = clean(row.find('a.job-link').first().text());
    if (!/^\d+$/.test(sourceId) || !heading) return;
    const cell = (name: string) => {
      const el = row.find(`.posting-cell-content.${name}`).first().clone();
      el.find('.posting-heading').remove();
      return clean(el.text());
    };
    const location = cell('location');
    // "Elexicon Energy | Powerline Technician Apprentice" → the part after the employer's name.
    const title = heading.includes(' | ') ? heading.slice(heading.indexOf(' | ') + 3).trim() : heading;
    rows.push({
      unit: cell('business-unit'),
      heading,
      job: {
        sourceId,
        url: `${base}/en/posting/${sourceId}`,
        title: title || heading,
        locationRaw: location && !/^\d+ locations?$/i.test(location) ? location : undefined,
        salaryRaw: clean(row.parent().find('.posting-salary').first().text()) || undefined,
        partial: true,
      },
    });
  });
  const pager = /Page\s+\d+\s+of\s+(\d+)/i.exec($('#total-jobs').text());
  return { rows, pages: pager ? Number(pager[1]) : 1 };
}

export function matchRows(rows: BoardRow[], match: string | string[] | undefined): RawJob[] {
  const names = (Array.isArray(match) ? match : match ? [match] : []).map((name) => name.toLowerCase());
  if (names.length === 0) return rows.map((row) => row.job);
  return rows
    .filter((row) => names.some((name) => row.unit.toLowerCase().includes(name) || row.heading.toLowerCase().includes(name)))
    .map((row) => ({ ...row.job, department: /^\d+ business units$/i.test(row.unit) ? undefined : row.unit || undefined }));
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const body = $('.rich-text-doc').first();
  if (!body.length || !clean(body.text())) structureChanged('talentnest: posting page has no rich-text-doc block');
  // "Posted On: November 24, 2026 / Last Day to Apply: December 08, 2026 / Pay: $33.50 to $55.84 per hour"
  const header = clean($('.posting-header').first().text());
  const field = (label: string, next: string) => new RegExp(`${label}:\\s*(.+?)\\s*(?:${next}|$)`, 'i').exec(header)?.[1];
  return {
    ...job,
    partial: false,
    descriptionHtml: body.html() ?? '',
    postedAt: parseDate(field('Posted On', 'Last Day to Apply:|Pay:')) ?? undefined,
    closesAt: parseDate(field('Last Day to Apply', 'Pay:')) ?? undefined,
    salaryRaw: field('Pay', '$^') ?? job.salaryRaw,
  };
}

/** The whole board, read once per run however many employers share it. */
const boards = new Map<string, Promise<BoardRow[]>>();

async function readBoard(ctx: AdapterContext, base: string): Promise<BoardRow[]> {
  const rows: BoardRow[] = [];
  const seen = new Set<string>();
  let pages = 1;
  for (let page = 1; page <= pages && page <= 50; page++) {
    const res = await ctx.http.get(page === 1 ? `${base}/en/jobs?show_jobs=true` : `${base}/en?page=${page}&show_jobs=true`);
    const parsed = parseList(res.text, base);
    if (page === 1) pages = parsed.pages;
    for (const row of parsed.rows) {
      if (seen.has(row.job.sourceId)) continue;
      seen.add(row.job.sourceId);
      rows.push(row);
    }
  }
  // An empty shared board has not been seen; do not take "no rows" on trust.
  if (rows.length === 0) structureChanged('talentnest: the board lists no postings at all');
  return rows;
}

export const adapter: Adapter = {
  name: 'talentnest',
  async list(ctx) {
    const base = String(ctx.params.base).replace(/\/$/, '');
    let board = boards.get(base);
    if (!board) {
      board = readBoard(ctx, base);
      boards.set(base, board);
      // A failed read is not remembered: the next employer on the board tries again.
      board.catch(() => boards.delete(base));
    }
    const rows = await board;
    const jobs = matchRows(rows, ctx.params.match);
    return { jobs, evidence: `${jobs.length} of ${rows.length} posting(s) on the board match ${JSON.stringify(ctx.params.match ?? 'all')}` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
