// VidCruiter "HiringPlatform" job boards: https://<host>/list/<board> lists processes (10 a page, ?page=N),
// each linking to /processes/<uuid>, the posting page. robots.txt on these hosts allows exactly those two paths.
//
// params: { host: "stratford.hiringplatform.ca", board: "careers" }

import type { Adapter, RawJob } from '../types.ts';
import { absoluteUrl, clean, loadHtml, structureChanged } from './util.ts';

const PROCESS = /\/processes\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const EMPTY = /no (?:open |current |available |active )?(?:positions|jobs|job postings|postings|opportunities|openings|vacancies)|not currently (?:hiring|recruiting)|aucun (?:poste|emploi)/i;

export interface BoardPage { jobs: RawJob[]; /** Path of the next page, when there is one. */ next?: string; /** The page's own "nothing posted" wording. */ emptyNotice?: string }

export function parseList(html: string, base: string): BoardPage {
  const $ = loadHtml(html);
  const board = $('.vidcruiter-job-board').first();
  if (!board.length) structureChanged('hiringplatform: page has no job board');
  const jobs: RawJob[] = [];
  board.find('.vidcruiter-job-item').each((_, node) => {
    const item = $(node);
    const link = item.find('.vidcruiter-job-item-title a[href]').first();
    const id = PROCESS.exec(link.attr('href') ?? '')?.[1]?.toLowerCase();
    const title = clean(link.text());
    if (!id || !title) return;
    jobs.push({
      sourceId: id,
      url: `${base}/processes/${id}?locale=en`,
      title,
      categoryRaw: clean(item.find('.vidcruiter-job-item-description-title').first().text()) || undefined,
      partial: true,
    });
  });
  const next = board.find('.pagination a[rel="next"]').first().attr('href');
  let emptyNotice: string | undefined;
  if (!jobs.length) {
    // Posting links without recognisable items mean the layout changed, not that nothing is posted.
    if ($('a[href*="/processes/"]').length) structureChanged('hiringplatform: job board has posting links but no recognisable items');
    // An empty board renders its intro and an empty pager block, with no wording of its own.
    emptyNotice = EMPTY.exec(clean(board.text()))?.[0] ?? (board.find('.paginate').length ? 'board page lists no postings (empty pager)' : undefined);
    if (!emptyNotice) structureChanged('hiringplatform: job board has no postings and no sign that it is empty');
  }
  return { jobs, next: next || undefined, emptyNotice };
}

export function parseDetail(html: string, job: RawJob): RawJob {
  const $ = loadHtml(html);
  const container = $('.vidcruiter-job-board-individual-container').first();
  if (!container.length) structureChanged('hiringplatform: posting page has no job container');
  const header = container.find('.vidcruiter-job-board-individual-header').first();
  const title = clean(header.find('.vidcruiter-job-item-title').first().text());
  const places = header.find('i[class*="fa-location"]').parent().find('li').toArray().map((li) => clean($(li).text())).filter(Boolean);
  const category = clean(header.find('.vidcruiter-job-item-description-title').first().text());
  header.remove();
  container.find('script,style,.vidcruiter-job-board-apply-now-top,.vidcruiter-job-board-apply-now-bottom,a.btn').remove();
  const body = container.html() ?? '';
  if (clean(container.text()).length < 80) structureChanged('hiringplatform: posting page has no text');
  return {
    ...job,
    partial: false,
    title: title || job.title,
    descriptionHtml: body,
    locationRaw: places.join('; ') || job.locationRaw,
    categoryRaw: category || job.categoryRaw,
  };
}

export const adapter: Adapter = {
  name: 'hiringplatform',
  async list(ctx) {
    const base = `https://${ctx.params.host}`;
    const jobs: RawJob[] = [];
    const seen = new Set<string>();
    let path: string | undefined = `/list/${ctx.params.board}`;
    let pages = 0;
    let emptyNotice: string | undefined;
    while (path && pages < 60) {
      const res = await ctx.http.get(absoluteUrl(path, base));
      // An unknown board name is redirected to the host's default board.
      if (!new URL(res.url).pathname.toLowerCase().startsWith(`/list/${String(ctx.params.board).toLowerCase()}`)) {
        structureChanged(`hiringplatform: board "${ctx.params.board}" was redirected to ${new URL(res.url).pathname}`);
      }
      const page = parseList(res.text, base);
      pages++;
      emptyNotice = page.emptyNotice;
      const fresh = page.jobs.filter((job) => !seen.has(job.sourceId));
      for (const job of fresh) {
        seen.add(job.sourceId);
        jobs.push(job);
      }
      // A "next" page that brings nothing new means the pager is looping.
      path = fresh.length ? page.next : undefined;
    }
    return { jobs, evidence: jobs.length ? `board lists ${jobs.length} posting(s) on ${pages} page(s)` : `empty board: ${emptyNotice}` };
  },
  async detail(ctx, job) {
    const res = await ctx.http.get(job.url);
    return parseDetail(res.text, job);
  },
};
