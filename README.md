# Public Jobs

Public-sector jobs across southern Ontario (municipalities, provincial and federal agencies, hospitals,
universities and colleges, police, transit, utilities, libraries and more), collected from employers' own
career sites and published as a fast static website at **[publicjobs.meshrahman.com](https://publicjobs.meshrahman.com)**.
A Mesh Rahman project, styled to match [meshrahman.com](https://meshrahman.com).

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
| `Dockerfile`, `docker-compose.yml` | Running it on your own server instead (see "Running it at home") |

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

## Running it at home

One long-running process does everything the GitHub workflow does: it serves the site, re-reads the career
sites every 6 hours, checks the run, rebuilds in a side folder and swaps the new site in. A run that looks
wrong is undone, and the site keeps its last good postings. No GitHub, Cloudflare or domain needed.

**Get it onto the machine** with the postings collected so far (without the last line, the first start
collects from scratch, which takes about half an hour):

```bash
git clone https://github.com/<owner>/<repository> publiclyhiring
cd publiclyhiring
git worktree add data data
```

To update the code later: `git pull`, then `docker compose up -d --build`. The running copy keeps its own
postings; it does not need the GitHub workflow.

**With Docker** (any home server, NAS, or Docker Desktop):

```bash
cp .env.example .env      # then set SITE_URL to the address you will open it at
docker compose up -d
```

Open `http://<server-address>:4173`. Postings are kept in the `jobs-data` volume, which starts with the
postings shipped in `data/`. Logs: `docker compose logs -f`. After changing the code: `docker compose up -d --build`.

**Without Docker** (Node 22.18 or later): `npm ci --omit=dev`, then `npm run homelab`. Settings come from the
environment, for example `SITE_URL=http://192.168.1.20:4173 npm run homelab` (PowerShell:
`$env:SITE_URL="http://192.168.1.20:4173"; npm run homelab`).

| Setting | Default | |
|---|---|---|
| `SITE_URL` | `http://localhost:4173` | The address you open it at. Used in feeds, calendar files and share links; page links work at any address. |
| `PORT` | `4173` | |
| `UPDATE_HOURS` | `6` | Hours between collections; `0` serves the saved postings without collecting. |
| `COLLECT_ARGS` | | Extra collector options, e.g. `--only city-of-brampton,lcbo`. |

**On a dashboard.** `/status.json` reports open postings, failing sources, the last and next update, and any
problem; it doubles as a health check. The compose file carries labels for [Homepage](https://gethomepage.dev),
which adds the site by itself when Homepage watches Docker. To add it by hand with a live count, put this in
Homepage's `services.yaml`:

```yaml
- Public Jobs:
    href: http://192.168.1.20:4173
    icon: mdi-briefcase-search
    description: Public-sector jobs in southern Ontario
    widget:
      type: customapi
      url: http://192.168.1.20:4173/status.json
      mappings:
        - field: openJobs
          label: Open jobs
          format: number
        - field: failedSources
          label: Failing sources
          format: number
        - field: lastUpdate
          label: Updated
          format: relativeDate
```

Other dashboards (Homarr, Dashy, Heimdall and the like) take a plain link to `SITE_URL`, with `/status.json`
as the health check.

Browsers only allow "Use my location" on HTTPS or `localhost`; over a plain `http://` network address, search by
place name instead, or put the site behind your reverse proxy with a certificate.

## Going live: one-time setup

Pick where the public site lives. Until one of these is set up, runs on GitHub only test and build (on a push
or a manual run) and the scheduled collections are skipped, so a private repository's free Actions minutes are
not used up. [Running it at home](#running-it-at-home) works either way.

### Cloudflare (free, works with a private repository)

1. **API token.** Open [this pre-filled token form](https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%5D&accountId=%2A&zoneId=all&name=Public%20Jobs%20publishing) (signed in to Cloudflare). It asks for only two
   permissions: *Account → Workers Scripts → Edit* and *Account → Account Settings → Read*, on all your accounts.
   Click *Continue to summary → Create Token* and copy the token. (Building it by hand: *My Profile → API Tokens →
   Create Token → Create Custom Token*, add those two permissions, and under *Account Resources* pick *Include → All accounts*.)
2. **GitHub secret.** In this repository: *Settings → Secrets and variables → Actions → New repository
   secret*, name `CLOUDFLARE_API_TOKEN`, paste the token. That is the only secret needed. (If the token reaches more
   than one Cloudflare account, the run says so; then also add `CLOUDFLARE_ACCOUNT_ID`.)
3. **First run.** *Actions → Update jobs and publish → Run workflow* (tick “Rebuild and publish from the saved
   data” for a two-minute first publish). The site goes to `https://publiclyhiring.<your-subdomain>.workers.dev`;
   the run finds that address by itself and builds feeds, sitemaps and share links for it. From then on it
   updates four times a day. If your Cloudflare account has never had a workers.dev name, the run says so: run it
   again with a name (lowercase) in the “workers.dev name” box and it registers it.
4. **Your own domain.** See below.

### Your own domain

The site is meant to live at `publicjobs.meshrahman.com`. `meshrahman.com` is already on Cloudflare, so this is
one step in the dashboard: *Workers & Pages → publiclyhiring → Settings → Domains & Routes → Add → Custom domain*,
type `publicjobs.meshrahman.com`, *Add domain*. Cloudflare creates the DNS record and the certificate.

Nothing else changes. Each run checks whether that address serves this site (its `/summary.json` says
`"site": "public-jobs"`) and, once it does, builds canonical links, sitemaps, feeds and share cards for it; until
then it builds for the workers.dev address. The domain is attached in the dashboard rather than in
`wrangler.jsonc` so the publishing token never needs permission to edit the zone.

To use another domain, set a `CUSTOM_DOMAIN` variable (*Settings → Secrets and variables → Actions → Variables*);
a `SITE_URL` variable overrides the address outright.

### On meshrahman.com

`/summary.json` is the small, CORS-open file a card on the personal site reads for a live count:

```json
{ "site": "public-jobs", "name": "Public Jobs", "url": "https://publicjobs.meshrahman.com/",
  "openJobs": 2140, "employersHiring": 96, "sourcesRead": 120, "newThisWeek": 410,
  "closingSoon": 230, "government": 880, "updated": "2026-12-09T15:02:11.000Z" }
```

It is cached for ten minutes and is not indexed.

### GitHub Pages (free for public repositories)

1. Make the repository public, then *Settings → Pages → Build and deployment → Source: **GitHub Actions***.
2. Under *Settings → Secrets and variables → Actions → Variables*, add `PUBLISH_TO_PAGES` = `true`.
3. *Actions → Update jobs and publish → Run workflow*. The site appears at `https://<owner>.github.io/<repository>/`;
   links work under that path because the build reads the address GitHub Pages reports.
4. **Your own domain later:** *Settings → Pages → Custom domain*, add the DNS records GitHub shows at your
   registrar, and tick *Enforce HTTPS*. The next run rebuilds the site for that address by itself.

If both are set up, Cloudflare wins.

### After it is live

- **Default branch.** Make `main` the repository's default branch (*Settings → General*): scheduled runs only
  start from the default branch.
- **Contact.** Pages send corrections and employer requests to `https://meshrahman.com/contact/`. Set a
  `CONTACT_URL` variable to point them somewhere else.
- **Search engines.** Add the site to Google Search Console and Bing Webmaster Tools and submit its `/sitemap.xml`.

### Costs and limits to know about

- **Cloudflare:** free up to 20,000 files per site. The build prints the file count and the publish check
  stops at 19,000 so it can never half-publish. Past that, the paid Workers plan (about US$5 a month) allows 100,000.
- **GitHub Pages:** free for public repositories; sites up to 1 GB (this one is about 120 MB) and about 100 GB
  of traffic a month.
- **GitHub Actions:** free and unlimited for a public repository. A private repository gets 2,000 minutes a
  month; a full collection takes 20–30 minutes, so four a day can run past that. Make the repository public,
  reduce the schedule in `update.yml`, or collect at home instead.
- GitHub pauses scheduled workflows in repositories with no activity for 60 days and emails you first;
  re-enable it from the Actions tab if that happens.

## How collecting works

- **Polite by design.** Every request goes through `scraper/http.ts`: it reads each site's `robots.txt` and
  obeys it, makes at most one request a second per site, and identifies itself as `PublicJobsBot` with a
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
- Search runs in the browser over one compact index file (keyword, place and distance, sector including
  “government only”, category, job type, pay and date), with the state kept in the address bar.
- Saved jobs, saved searches and “new since your last visit” live in the visitor's own browser. There are no
  accounts, cookies or tracking scripts.
- A posting that closes is removed on the next run; its address then shows a “this posting has closed” page.
- RSS feeds for every browse page are listed at `/feeds/`.

## Data

The `data` branch holds the current postings (`state/`), their text (`desc/`), a log of openings and closings
(`events/`), and the status of every source (`health.json`). It is written only by the update workflow.
