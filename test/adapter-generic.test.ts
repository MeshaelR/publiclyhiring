import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeed } from '../scraper/adapters/feed.ts';
import { parseDetailPage, parseListPage, sourceIdFor } from '../scraper/adapters/html.ts';

const LIST = `<html><body><h1 class="page-title">Careers</h1><ul class="jobs">
  <li class="job"><a href="/careers/roads-operator-2026-14/">Roads Operator</a><span class="loc">Works Yard</span><span class="close">December 18, 2026</span></li>
  <li class="job"><a href="/media/abc/deputy-clerk.pdf">Deputy Clerk</a></li>
  <li class="job"><a href="/careers/general-application/">General Application</a></li>
  <li class="job"><a href="mailto:hr@example.org">Email HR</a></li>
</ul><a class="next" href="?page=2">Next</a></body></html>`;

test('html: list page with fields, PDF links, exclusions and paging', () => {
  const page = parseListPage(LIST, 'https://town.example/careers/', {
    url: 'https://town.example/careers/', item: 'li.job', fields: { location: '.loc', closes: '.close' }, next: 'a.next',
    exclude: 'general application', detail: { content: 'main' },
  });
  assert.equal(page.jobs.length, 2);
  assert.deepEqual(page.jobs[0], {
    sourceId: 'careers/roads-operator-2026-14', url: 'https://town.example/careers/roads-operator-2026-14/', title: 'Roads Operator',
    locationRaw: 'Works Yard', closesAt: 'December 18, 2026', partial: true,
  });
  assert.equal(page.jobs[1].descriptionHtml, '', 'PDF postings are listed without text');
  assert.equal(page.next, 'https://town.example/careers/?page=2');
  assert.equal(page.empty, false);
});

test('html: an empty page needs its "nothing open" text or anchor', () => {
  const none = '<html><body><h1 class="page-title">Careers</h1><p>There are no current opportunities.</p></body></html>';
  assert.equal(parseListPage(none, 'https://t.example/', { url: '', item: 'li.job', empty: 'no current opportunities' }).empty, true);
  assert.equal(parseListPage(none, 'https://t.example/', { url: '', item: 'li.job', anchor: 'h1.page-title' }).empty, true);
  assert.equal(parseListPage(none, 'https://t.example/', { url: '', item: 'li.job' }).empty, false);
});

test('html: detail page', () => {
  const job = { sourceId: 'a', url: 'https://t.example/a', title: 'Roads Operator', partial: true };
  const out = parseDetailPage('<main><h1>Roads Operator II</h1><div class="share">Share</div><p>Plows roads.</p></main>', job, { content: 'main', remove: '.share, h1', title: 'main h1' });
  assert.equal(out.title, 'Roads Operator II');
  assert.equal(out.descriptionHtml, '<p>Plows roads.</p>');
  assert.equal(out.partial, false);
  assert.throws(() => parseDetailPage('<div>login</div>', job, { content: 'main' }), /not found/);
});

test('html: source ids', () => {
  assert.equal(sourceIdFor('https://x.example/jobs/view.aspx?id=42'), 'jobs/view?id=42');
  assert.equal(sourceIdFor('https://x.example/job/planner-ii/'), 'job/planner-ii');
  assert.equal(sourceIdFor('https://x.example/job/2026-014-planner/', '/job/(\\d{4}-\\d+)'), '2026-014');
});

test('feed: RSS and Atom', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Jobs</title>
    <item><title>Planner</title><link>https://c.example/job/planner/</link><guid isPermaLink="false">https://c.example/?p=77</guid><pubDate>Fri, 04 Dec 2026 15:00:00 +0000</pubDate><category>Planning</category><content:encoded><![CDATA[<p>Plans things.</p>]]></content:encoded></item>
    <item><title>Tender 12</title><link>https://c.example/tender/12/</link></item></channel></rss>`;
  const jobs = parseFeed(rss, { exclude: 'tender' });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].postedAt, '2026-12-04');
  assert.equal(jobs[0].descriptionHtml, '<p>Plans things.</p>');
  assert.equal(jobs[0].categoryRaw, 'Planning');
  const atom = '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Clerk</title><link href="https://a.example/jobs/9"/><id>tag:a.example,2026:9</id><updated>2026-12-01T12:00:00Z</updated><summary>Files.</summary></entry></feed>';
  assert.equal(parseFeed(atom)[0].sourceId, 'tag:a.example,2026:9');
  assert.throws(() => parseFeed('<html></html>'), /not an RSS/);
});
