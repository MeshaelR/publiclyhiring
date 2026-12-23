# Public Jobs

Public-sector jobs across the GTA and southern Ontario (cities, regions, provincial and federal agencies,
hospitals, universities and colleges, police, transit, utilities, libraries and more), collected from each
employer's own career site and published as a fast static website at
**[publicjobs.meshrahman.com](https://publicjobs.meshrahman.com)**.

There is no server and no database. A scheduled GitHub Actions job reads the career sites, saves what changed,
rebuilds the whole site and publishes it to Cloudflare.

```
GitHub Actions, 4× a day
  read career sites ──► tidy + classify ──► data branch (history of every change)
                                        └─► build static site ──► check ──► Cloudflare
```

## What is in here

| Path | What it is |
|---|---|
| `sources/employers.json` | Every employer: name, sector, home town, careers page, and how its postings are read |
| `sources/places.json` | Ontario places and regions used for location search (from GeoNames, CC BY 4.0) |
| `scraper/` | The collector: a polite fetch layer, one adapter per career system, a normaliser, change tracking |
| `site/` | The site generator: templates, styles, browser scripts, search index, sitemaps and feeds |
| `scripts/` | Publish checks, a local preview server, a tool for trying out a new employer |
| `test/` | Tests, using saved real responses in `scraper/fixtures/` |
| `.github/workflows/` | `update.yml` (collect, build, publish), `preview.yml` (a preview for each pull request), `ci.yml` (tests), `compact-data.yml` (monthly tidy-up of the data branch) |

Node 22 runs the TypeScript directly, so there is no compile step. The only runtime dependency is `cheerio`.

## Running it locally

```bash
npm ci
npm test              # tests
npm run typecheck     # type check, including unused code
npm run scrape        # read every career site into ./data (about half an hour the first time)
npm run build         # write the site to ./dist
npm run verify        # the same checks the publish job runs
npm run preview       # http://localhost:4173
```

To start from the postings already collected instead of scraping, check out the data branch first:
`git worktree add data data`.

`npm run scrape -- --only city-of-brampton,lcbo` reads just those employers, and `--dry-run` reads without saving.

## Publishing

The update workflow publishes to Cloudflare when the repository has a `CLOUDFLARE_API_TOKEN` secret. Until then,
scheduled runs are skipped.

1. **Token.** In Cloudflare, *My Profile → API Tokens → Create Token → Create Custom Token*, with
   *Account → Workers Scripts → Edit* and *Account → Account Settings → Read*. Add it to this repository as the
   `CLOUDFLARE_API_TOKEN` secret. If the token can reach more than one account, also add `CLOUDFLARE_ACCOUNT_ID`.
2. **First run.** *Actions → Update jobs and publish → Run workflow*. Tick "Rebuild and publish from the saved
   data" for a quick first publish. The site goes to `https://publiclyhiring.<your-subdomain>.workers.dev`. If
   the account has no workers.dev name yet, run it again with one in the "workers.dev name" box.
3. **Domain.** In Cloudflare, *Workers & Pages → publiclyhiring → Settings → Domains & Routes → Add → Custom
   domain*. Each run checks whether that domain serves this site (its `/summary.json` says `"site": "public-jobs"`)
   and from then on builds links, sitemaps and feeds for it. Set a `CUSTOM_DOMAIN` variable to use another domain,
   or `SITE_URL` to set the address outright.

**Previews.** Every pull request gets its own address on workers.dev (`pr-<number>-publiclyhiring.…`), built from
the saved postings. The workflow uploads a version without deploying it, so the live site does not change until
the pull request is merged.

**GitHub Pages instead.** Set a `PUBLISH_TO_PAGES` variable to `true` and choose *GitHub Actions* as the Pages
source. If both are set up, Cloudflare wins.

**After it is live.** Corrections and employer requests go to the owner's contact page. Set `CONTACT_URL` to send
them somewhere else. Submit `/sitemap.xml` to Google Search Console and Bing Webmaster Tools.

**Limits.** Cloudflare's free plan allows 20,000 files per site. The build prints its file count and the publish
check stops at 19,000. GitHub Actions is free for a public repository, and GitHub pauses scheduled workflows after
60 days without activity (re-enable them from the Actions tab).

## How collecting works

- **Polite.** Every request goes through `scraper/http.ts`, which obeys each site's `robots.txt`, makes at most one
  request a second per site, and identifies itself as `PublicJobsBot` with a link to the About page. It never signs
  in, solves a challenge or works around a block.
- **Link only.** Where a career site disallows automated collection, blocks it, or needs a signed-in browser, the
  employer is listed with a link to its careers page and nothing is copied. The reason is in the employer's `note`
  and on the site's Sources page.
- **Careful about silence.** An empty result is believed only when the source says so. A source that errors keeps
  its previous list, a posting has to be missing on two runs in a row to count as closed, and a sudden large drop
  at one employer is held back for a run.
- **One posting, one page.** Bilingual employers often list each job twice. Where an employer's list is mostly
  English with French copies, the French copies are skipped.
- **Run-level safety.** `scripts/gate.ts` refuses to save or publish a run where more than a quarter of the
  sources failed or the total fell by more than 40%.
- **Failing sources.** A source that fails four runs in a row is listed in a GitHub issue labelled `source-health`,
  which closes itself once everything reads again.

### Adding or fixing an employer

```json
{"id":"city-of-brampton","name":"City of Brampton","sector":"municipal","kind":"City","place":"brampton",
 "careersUrl":"https://careers.brampton.ca/","adapter":"successfactors","params":{"base":"https://careers.brampton.ca"}}
```

- `place` is a place id from `sources/places.json`. `sector` is one of `municipal provincial federal health
  education police transit utility library conservation housing social`.
- `adapter` names a file in `scraper/adapters/` (the comment at the top of each explains its `params`), or
  `link-only` with a `note`. Plain career pages use `html` (CSS selectors) or `feed` (RSS or Atom).
- `wide: true` marks province-wide or country-wide employers, whose postings are kept only when they name a place
  inside the coverage area.

Try an entry before committing it:

```bash
npm run probe -- --id city-of-brampton --details 2
```

## How the site is built

- One page per open posting with `JobPosting` structured data, plus browse pages by employer, place, region, the
  GTA, category and sector, and "category in place" pages where there is real choice.
- Search runs in the browser over one compact index file (keywords, place and distance, sector, category, job type,
  pay and date), with the state kept in the address bar. "GTA" works as a place.
- The map, the daily activity chart and the pay ranges are inline SVG and HTML drawn at build time.
- Saved jobs, saved searches and "new since your last visit" live in the visitor's own browser. There are no
  accounts, cookies or tracking scripts.
- `/summary.json` is a small, CORS-open file with the headline counts, for anything that wants to show a live number.

## Data

The `data` branch holds the current postings (`state/`), their text (`desc/`), a log of postings opened and closed
(`events/`), and the status of every source (`health.json`). Only the update workflow writes to it.
