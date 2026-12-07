# Publicly Hiring

Public-sector jobs across southern Ontario — municipalities, provincial and federal agencies, hospitals,
universities and colleges, police, transit, utilities, libraries and more — collected from employers' own
career sites and published as a fast static website. Intended home: **publiclyhiring.ca**.

There is no server and no database. A scheduled GitHub Actions job reads each career site, saves what
changed, rebuilds the whole site and publishes it to Cloudflare.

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
| `scraper/` | Collector: polite fetch layer, one adapter per career system, normaliser, change tracking |
| `site/` | Site generator: templates, styles, browser scripts, search index, sitemaps and feeds |
| `scripts/` | Publish checks, local preview, a tool for trying out a new employer |
| `test/` | Tests (`npm test`), using saved real responses in `scraper/fixtures/` |
| `.github/workflows/` | `update.yml` (collect → build → publish), `ci.yml` (tests), `compact-data.yml` (monthly tidy-up) |

Node 22 runs the TypeScript directly; there is no compile step. The only runtime dependency is `cheerio` (HTML parsing).

## Running it yourself

```bash
npm ci
npm test              # tests and offline checks
npm run scrape        # read every career site into ./data (takes a while the first time)
npm run build         # write the site to ./dist
npm run verify        # the same checks the publish job runs
npm run preview       # http://localhost:4173
```

Useful options: `npm run scrape -- --only city-of-brampton,lcbo` reads just those employers;
`--dry-run` reads without saving.

## Going live — one-time setup

1. **Domain.** Register `publiclyhiring.ca` (and `publiclyhiring.com` if you want it to redirect).
2. **Cloudflare.** Create a free account and add the domain to it (Cloudflare shows you two nameservers to
   set at your registrar).
3. **API token.** In Cloudflare: *My Profile → API Tokens → Create Token → “Edit Cloudflare Workers”
   template*. Copy the token. Copy your **Account ID** from the account overview page.
4. **GitHub secrets.** In this repository: *Settings → Secrets and variables → Actions → New repository
   secret*. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
5. **First run.** *Actions → Update jobs and publish → Run workflow*. It collects, builds and publishes to a
   `*.workers.dev` address shown at the end of the “Publish” step. Check the site there.
6. **Attach the domain.** In Cloudflare: *Workers & Pages → publiclyhiring → Settings → Domains & Routes →
   Add → Custom domain → `publiclyhiring.ca`*. Then uncomment the `routes` line in `wrangler.jsonc`.
7. **Redirect the .com** (optional). Add `publiclyhiring.com` to Cloudflare and create a redirect rule sending
   everything to `https://publiclyhiring.ca`.
8. **Contact address.** Pages show `hello@publiclyhiring.ca` for corrections and employer requests. Set up
   that mailbox (Cloudflare Email Routing can forward it for free), or set a different address under
   *Settings → Secrets and variables → Actions → Variables → `CONTACT_EMAIL`*.
9. **Search engines.** Add the site to Google Search Console and Bing Webmaster Tools and submit
   `https://publiclyhiring.ca/sitemap.xml`.

If the site address is not `https://publiclyhiring.ca`, set the `SITE_URL` variable in the same place.

### Costs and limits to know about

- **Cloudflare:** free up to 20,000 files per site. The build prints the file count and the publish check
  stops at 19,000 so it can never half-publish. Past that, the paid Workers plan (about US$5 a month) allows 100,000.
- **GitHub Actions:** free and unlimited for a public repository. A private repository gets 2,000 minutes a
  month, which four runs a day may exceed — keep the repository public, or reduce the schedule in `update.yml`.
- GitHub pauses scheduled workflows in repositories with no activity for 60 days and emails you first;
  re-enable it from the Actions tab if that happens.

## How collecting works

- **Polite by design.** Every request goes through `scraper/http.ts`: it reads each site's `robots.txt` and
  obeys it, makes at most one request a second per site, and identifies itself as `PubliclyHiringBot` with a
  link to the About page. It never signs in, solves a challenge or works around a block.
- **Link-only employers.** Where a career site disallows automated collection, blocks it, or needs a
  signed-in browser, the employer is listed with a link to its careers page and nothing is copied. The reason
  is in the employer's `note` and shown on the site's Sources page.
- **Careful about silence.** An empty result is only believed when the source positively says so. A source that
  errors keeps its previous list. A posting must be missing on two runs in a row before it is treated as closed,
  and a sudden large drop at one employer is held back for one run.
- **One posting, one page.** Bilingual employers (City of Ottawa, Canada Post) list every job twice, once in
  each language. Where a real share of an employer's list is in French and the rest in English, the French
  copies are skipped. An employer that posts only in French is left alone.
- **Run-level safety.** `scripts/gate.ts` refuses to save or publish a run in which more than a quarter of
  sources failed or the total fell by more than 40%.
- **Failing sources.** A source that fails four runs in a row is listed in a GitHub issue labelled
  `source-health`, which closes itself when everything reads again.

### Adding or fixing an employer

Each entry in `sources/employers.json` looks like this:

```json
{"id":"city-of-brampton","name":"City of Brampton","sector":"municipal","kind":"City","place":"brampton",
 "careersUrl":"https://careers.brampton.ca/","adapter":"successfactors","params":{"base":"https://careers.brampton.ca"}}
```

- `place` is a place id from `sources/places.json`; `sector` is one of `municipal provincial federal health
  education police transit utility library conservation housing social`.
- `adapter` names a file in `scraper/adapters/` (the comment at the top of each explains its `params`), or
  `link-only` with a `note`.
- `wide: true` marks province- or country-wide employers, whose postings are kept only when they name a
  place inside the coverage area.
- Plain career pages with no known system use the `html` adapter (CSS selectors) or `feed` (RSS/Atom).

Try an entry before committing it:

```bash
npm run probe -- --id city-of-brampton --details 2
npm run probe -- workday '{"host":"lcbo.wd3.myworkdayjobs.com","tenant":"lcbo","site":"LCBOCareerSite"}' --place toronto
```

## How the site is built

- One page per open posting, with `JobPosting` structured data, plus browse pages by employer, place, region,
  category and sector, and “category in place” pages where there is real choice.
- Search runs in the browser over one compact index file — keyword, place and distance, sector (including
  “government only”), category, job type, pay, date — with the state kept in the address bar.
- Saved jobs, saved searches and “new since your last visit” live in the visitor's own browser. There are no
  accounts, cookies or tracking scripts.
- A posting that closes is removed on the next run; its address then shows a “this posting has closed” page.
- RSS feeds for every browse page are listed at `/feeds/`.

## Data

The `data` branch holds the current postings (`state/`), their text (`desc/`), a log of openings and closings
(`events/`), and the status of every source (`health.json`). It is written only by the update workflow.
