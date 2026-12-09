# Plan 11 findings, 2026-12-08

The research behind [plan 11](./completed/2026-12-08-plan-11-after-0-9-0.md). Seven read-only passes on 2026-12-08, one per open area, at `d1ce9ee8c` (0.9.0 released). Each report marks what it verified (read in code, run, or fetched) and what it inferred. Live requests followed the crawl policy: robots.txt first, the Trommel User-Agent, at most three GETs per board, one at a time; no keyed API was called and no browser drove a job site. The coordinator re-checked the claims that decide a phase (the plugin `logger.error` count, the runtime image base, the Jooble and Adzuna setting names, the `EVER_JOBS_CRAWL_POLICIES` fields, Assay's keyword-sync categories) before adopting them.

Sections: 1 broken boards · 2 browser in the image · 3 error log · 4 country data · 5 items parked "when needed" · 6 keyed sources · 7 old questions and small fixes.


---

## 1. Four boards whose plugin fails every search: research and decisions (2026-12-08)

Scope: plan 10 Phase L, `docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md:104`; Spec 10035 §2 table rows 25-28 (`.specify/specs/10035-retire-closed-boards/spec.md`).
Read-only research. Repo at `d1ce9ee8c` (develop).

### Summary

| Board | Verdict | Market tag | One-line reason |
| --- | --- | --- | --- |
| nodesk | **FIX** (S, about half a day) | `GLOBAL` (`source-markets.ts:143`) | `/api/jobs/` never existed; the board publishes an RSS feed at `/remote-jobs/index.xml` (live 200 today, 10 items, many US-only remote jobs). |
| iosdevjobs | **RETIRE** (Q-162, removeIn 0.10.0) | `GLOBAL` (`:161`) | The site is closed: its home page says "iOS Dev Jobs is no longer active" (live 200 today; holding page since March 2026). |
| jobsacuk | **RETIRE** (new Q-163, removeIn 0.10.0) | `countries('GB')` (`:52`) | The RSS feeds were withdrawn (last good capture 2022-10); a fix is an HTML + JSON-LD rewrite for a GB-only board that `EVER_JOBS_MARKETS=US` skips anyway. |
| web3career | **KEY**, and RETIRE (Q-163, removeIn 0.11.0) until the owner gets one | `GLOBAL` (`:154`) | The API is now token-only (free, by sign-up form) and its response shape changed; the plugin needs a rewrite behind a token. |

Correction to record: Q-162's resolution (`docs/questions.md:23`) and Spec 10035 row 26 call iosdevjobs a live board with a broken endpoint. It is closed, so it belongs in the Q-162 batch.

### Method and request budget

- Web search was unavailable in this session (every query returned "Web search cancelled"; DuckDuckGo served a bot challenge). Evidence comes from the plugin source, the Internet Archive (Wayback CDX and `id_` snapshots, third-party, not the boards) and the boards' own documentation.
- Live requests to each board: robots.txt first, then at most 2 more, one at a time, User-Agent `Mozilla/5.0 (compatible; Trommel/1.0; +https://github.com/jrmatherly/Trommel/blob/develop/docs/CRAWLER.md)`. No disallowed path was requested.

| Board | Live GETs (status) |
| --- | --- |
| nodesk.co | `/robots.txt` 200; `/remote-jobs/index.xml` 200; `/remote-jobs/us/index.xml` 404 |
| iosdevjobs.com | `/robots.txt` (HTML "Page not found" page); `/` 200 |
| www.jobs.ac.uk | `/robots.txt` 200; `/jobs/computer-science?format=rss` **500** |
| web3.career | `/robots.txt` 200; `/api/v1?token=public` **302** to `/web3-jobs-api` |

Every board's plugin also sends a browser User-Agent from its constants file (Chrome 129 string), which `.claude/rules/plugins.md` ("Do not set a browser User-Agent") forbids for new code. Any FIX should drop it.

None of the four has a unit `*.service.spec.ts`; each has only an `*.e2e-spec.ts` and is listed in `scripts/__tests__/fixtures/plugin-rules-baseline.json` (lines 259, 262, 273, 296). A FIX adds the spec and drops the baseline line (`UPDATE_PLUGIN_RULES_BASELINE=1`).

---

### 1. nodesk: FIX

#### Plugin today

- `packages/plugins/source-nodesk/src/nodesk.constants.ts:1` `NODESK_API_URL = 'https://nodesk.co/api/jobs/'`; `:2-6` browser UA.
- `packages/plugins/source-nodesk/src/nodesk.service.ts:41-56` expects a JSON array or `{ jobs: [] }`; `:58-69` filters by `searchTerm` on title and tags; `:103-146` maps `title`, `url`, `company`, `company_logo`, `description`, `location`, `published_at`/`date`, `tags`. `:141` `isRemote: (true) || …`.
- `nodesk.types.ts:1-14` is a guessed JSON shape.

#### What the board offers

- `/api/jobs/` was never captured by the Wayback Machine (CDX returns nothing for `nodesk.co/api/jobs/`). Inferred: the endpoint never existed; the plugin was written against a guessed API.
- NoDesk is a static Hugo-style site on Netlify behind Cloudflare (live response headers: `cache-status: "Netlify Edge"`, `server: cloudflare`). Search on the site uses Algolia (`https://0586L1SOK8-dsn.algolia.net` preconnect, `/js/algoliasearch.min.js`), which is not a published API.
- **RSS feed, live:** `GET https://nodesk.co/remote-jobs/index.xml` → 200 `application/xml`, 15,553 bytes, 10 `<item>`s, newest `pubDate` "Tue, 08 Dec 2026 11:30:08 +0200". The listing page `/remote-jobs/` advertises it (`<link … type=application/rss+xml title=NoDesk href=/remote-jobs/index.xml>`, seen in the 2026-12-03 Wayback copy).
  - Item fields: `<title>` "Senior Software Engineer at ECP" (format `<role> at <company>`), `<description>` (plain-text summary, HTML entities), `<pubDate>` RFC 822, `<guid>` and `<link>` both `https://nodesk.co/remote-jobs/<company>-<role-slug>/`.
  - Descriptions often name the country: "This is a full-time position that can be done remotely anywhere in the United States." (2026-01-09 archived feed; Dropbox item).
  - The feed carries only the newest 10 jobs (Hugo's default RSS limit). The 2026-01-09 archived copy also had 10.
- Category feeds: `/remote-jobs/us/index.xml` → 404 live (the HTML page `/remote-jobs/us/` exists, Wayback 2026-10-08). `/remote-jobs/engineering/index.xml` was last captured in 2022. Only the main feed is available.
- The listing page `/remote-jobs/` links about 57 job pages (2026-12-03 copy, 162 KB), no JSON-LD, so an HTML scraper would add 47 more jobs at the cost of one detail fetch each. Not recommended.

#### Terms and robots

- robots.txt: `User-agent: *` / `Allow: /` with `Content-Signal: search=yes,ai-train=no,use=reference`; training crawlers (ClaudeBot, GPTBot, CCBot…) are disallowed. `ai-input` is not stated, which by the file's own preamble "neither grants nor restricts".
- Terms of Use (`https://nodesk.co/legal/terms/`, Wayback 2026-04-19): users must not "Use any technical or other means … to 'mirror', 'frame', 'scrape', 'crawl' or 'spider' any web pages or other services contained in our Site" nor "access our Site by any means other than through the interfaces provided by our Site". Inferred: an RSS feed the site publishes and advertises is an interface it provides; scraping the HTML or the Algolia index is not. This argues for the feed only.

#### Fix (exact)

1. `nodesk.constants.ts`: `NODESK_FEED_URL = 'https://nodesk.co/remote-jobs/index.xml'`; drop the browser UA (Accept `application/rss+xml, application/xml`).
2. `nodesk.service.ts`: replace the JSON branch with an RSS parse (the same `<item>` split and CDATA/plain `extractTag` as `iosdevjobs.service.ts:89-129`, or a shared helper if one exists in `@ever-jobs/common`); decode HTML entities in title and description.
3. Map: title and company from `<title>` split on the last `" at "` (`lastIndexOf(' at ')`), `jobUrl` = `<link>`, `id` = `nodesk-<last path segment of guid>`, `datePosted` = `toDateOnly(pubDate)`, description from `<description>`, `isRemote: true` (fix the `(true) ||` expression), location: none from the feed; leave it empty or run the existing country text reader on the description if one exists. No tags, so drop `skills`.
4. Keep the `searchTerm` filter on title and description; bound to `resultsWanted`.
5. `nodesk.types.ts`: an RSS item type.
6. Tests: `__tests__/nodesk.service.spec.ts` with a fixture of today's feed (happy path: 10 items, title/company split, date) and a failure test asserting the diagnostic reason on a 404; remove the baseline line.

Size: S, about half a day. Evidence it will work: the live feed answered 200 with the fields above to the Trommel UA today.

Value: low but real. At most 10 jobs per search before the `searchTerm` filter, so most keyword searches return 0 to 2 jobs; many are US remote roles (Dropbox "anywhere in the United States", ClickHouse "AMER", Valsoft "West Coast"). The alternative is RETIRE; choose it if half a day is not worth 10 jobs.

---

### 2. iosdevjobs: RETIRE (Q-162, removeIn 0.10.0)

#### Plugin today

- `packages/plugins/source-iosdevjobs/src/iosdevjobs.constants.ts:1` `IOSDEVJOBS_RSS_URL = 'https://iosdevjobs.com/jobs.rss'`.
- `iosdevjobs.service.ts:89-129` regex RSS parser; `:146-198` maps `"Title @ Company"`.

#### Evidence the board closed

- Live `GET https://iosdevjobs.com/` → 200; the body says "iOS Dev Jobs is no longer active. Thanks to everyone who used it to either find amazing candidates or to find a new position!" and links nothing but Google Fonts.
- Live `/robots.txt` returns an HTML "Page not found" page.
- Wayback, home page: a full job board on 2026-02-16 (8,588 bytes, filters, "Post a job"); a 301 on 2026-03-09; from 2026-03-10 on a 2.6 KB page (2026-03-10, 04-15, 06-17, 07-18, 08-11, 09-12), which the 2026-09-12 copy shows is the "no longer active" page.
- Wayback, `/jobs.rss`: 200 `application/rss+xml` through 2025-08-13 (last good items "Founding Senior Mobile Engineer @ Neon", 2025-08-12), 404 on 2026-06-17 and 2026-10-28.

#### Action

Add `[Site.IOSDEVJOBS]: { question: 'Q-162', removeIn: '0.10.0' }` to `RETIREMENTS` in `packages/plugin/src/config/retired-sources.ts:13-22` with the comment `// "iOS Dev Jobs is no longer active" on the home page since March 2026.`, and mark the service `@deprecated` with target 0.10.0, as Spec 10035 did for androidjobs. Update Q-162's resolution and Spec 10035's row 26 (iosdevjobs is closed, not a broken endpoint).

---

### 3. jobsacuk: RETIRE (new Q-163, removeIn 0.10.0)

#### Plugin today

- `packages/plugins/source-jobsacuk/src/jobsacuk.constants.ts:1-2`: base `https://www.jobs.ac.uk/jobs`, category `computer-science`; `jobsacuk.service.ts:43-44` requests `https://www.jobs.ac.uk/jobs/computer-science?format=rss` on every search (one fixed category; `JOBSACUK_CATEGORIES` at `constants.ts:3-11` is unused). Note: Spec 10035 tested `/jobs?keywords=engineer` (404), which is not the URL the plugin sends.
- `:143-145` sets every job's country to "United Kingdom".

#### What the board offers

- Live `GET https://www.jobs.ac.uk/jobs/computer-science?format=rss` → **HTTP 500**, `text/html` (29,288-byte error page).
- Wayback: this exact URL was 200 `application/rss+xml` on 2022-10-04; `/jobs/computer-science` is a 301 by 2024-06-16. The "RSS Feeds" page `/feeds` (which listed `/jobs/<subject>/?format=rss`, e.g. `/jobs/computer-science/?format=rss`, `/jobs/software-engineering/?format=rss` in its 2019 copy) was last captured 2022-05-18. Inferred: the feeds were withdrawn between 2022 and 2024.
- Today the search lives at `/search/<subject>` (e.g. `/search/computer-sciences`, Wayback 2026-07-19): server-rendered HTML with 25 `/job/<ID>/<slug>` links per page, no feed link and no JSON-LD.
- Job detail pages carry one `JobPosting` JSON-LD block (Wayback 2026-08-15 of `/job/DSH405/teaching-assistant-in-computer-science`: `JobPosting`, `Organization`, `Place`, `PostalAddress`, `MonetaryAmount`), so `parseJobPostingLd` (`packages/common/src/utils/jsonld.ts:167`) would read them.
- robots.txt: `Disallow: /job/feedback/`, `/enhanced/fp/`; sitemap `https://www.jobs.ac.uk/sitemapindex.xml`. Search and job pages are allowed.
- Terms (`/legal/terms-and-conditions`, Wayback 2026-11-07): "You can download, print and copy material from the Company's Website for your own personal use. You must not reproduce any part of the Company's Website or its material unless…" (no explicit scraping clause found).

#### Why retire, not fix

- A fix is a new scraper: list page(s) per subject or keyword search, then one detail fetch per job, sequential (crawl rule), then JSON-LD mapping and tests. Size M, about 1 to 2 days, and two requests' worth of new fragility per job.
- Market: `countries('GB')` (`source-markets.ts:52`). A deployment with `EVER_JOBS_MARKETS=US` never registers it, so it delivers nothing to the US Assay deployment either way. UK academic jobs are a narrow audience for this fork.
- The terms restrict reproduction to personal use.

#### Action

Add `[Site.JOBSACUK]: { question: 'Q-163', removeIn: '0.10.0' }` with `// The RSS feeds were withdrawn (last served 2022); the plugin's URL answers 500.` and a Q-163 entry in `docs/questions.md` ("Boards whose plugin broke while the board lives: nodesk, jobsacuk, web3career"), options FIX / RETIRE / KEY per board, resolved as this file recommends. If a GB deployment ever wants it, the rebuild path is the JSON-LD route above.

---

### 4. web3career: KEY (free token by sign-up); RETIRE (Q-163, removeIn 0.11.0) until the owner gets one

#### Plugin today

- `packages/plugins/source-web3career/src/web3career.constants.ts:1` `https://web3.career/api/v1`; `web3career.service.ts:43-46` sends `params: { token: 'public' }`.
- `:50-60` expects an array of jobs or `{ data | jobs }`; `:107-160` maps `url|link`, `salary_min/max/currency`, `date_posted|created_at`, `is_remote|remote`, `tags`.

#### What the board offers

- Live `GET https://web3.career/api/v1?token=public` → **302**, `location: https://web3.career/web3-jobs-api` (body "You are being redirected"). The token `public` is no longer accepted.
- `https://web3.career/web3-jobs-api` (Wayback 2026-11-12): "Web3 Jobs API. Free access to 103,354 Web3 job listings via a single API endpoint", with a sign-up form (fields "Email" and "Website where you'll use this API", Cloudflare Turnstile, POST `/web3-jobs-api`) and a "Read the docs" link to `https://docs.bondex.app/api-reference` (web3.career is "Part of the Bondex ecosystem").
- Documentation (docs.bondex.app, fetched today):
  - Base `https://web3.career/api/v1` (JSON) and `/api/v1.xml` (RSS), `GET`, token as the `token` query parameter (required). Getting one: "Visit web3.career/web3-jobs-api, sign up or log in, generate your API token". No price is stated anywhere; the landing page says "Free access".
  - Parameters: `tag` (one exact slug from a fixed enum of 56, e.g. `backend`, `full-stack`, `solidity`, `rust`, `product-manager`, `marketing`; invalid tags silently return empty), `country` (slug such as `united-states`), `remote=true`, `limit` 1-100 (default about 20, no offset or cursor; always the newest listings), `show_description`.
  - Response: a top-level array of mixed types, typically `[string, string, Job[]]`; take the first element that is an array (fallback: the root array is the jobs).
  - Job fields: `id`, `title`, `company`, `location` ("Remote", "New York, US"), `remote` (boolean), `description` (HTML), `tags` (string[]), `apply_url` (with tracking parameters), `url` (job page without tracking), `salary` (free-text string, often absent), `postedAt` (format varies). `additionalProperties: true`.
  - Rate limited (429). 401 for a bad token, 403 for permissions.
  - Mandatory terms: link to jobs with `apply_url` as a follow link (no `rel="nofollow"`, `ugc`, `sponsored`); never modify `apply_url` or add UTM parameters; keep the token private ("do not … use [it] across multiple unrelated projects"); never log the full request URL (the token is in it). "Failure to provide follow links back to web3.career will result in API access suspension."
- robots.txt: everything allowed except `/metrics*`.

#### KEY fix (exact), if the owner obtains a token

1. Owner: submit the form at `https://web3.career/web3-jobs-api` (email + the deployment's website; free; Turnstile, so a person does it), then set the token in home-cluster as, say, `WEB3CAREER_API_TOKEN`.
2. Service: read the env var at construction like `source-findwork/src/findwork.service.ts:30,42-45`, and with no token skip without a request (the same missing-key path the other keyed sources take, so it joins the plan 10 Phase L "sources that never run for want of a key" list).
3. Request `GET /api/v1?token=…&limit=min(resultsWanted,100)`; add `tag=<slug>` only when `searchTerm` lower-cased and hyphenated is in the documented tag enum (otherwise fetch the newest and filter locally on title and tags, as today); add `country=united-states` when the request's country is the US. Drop the browser UA.
4. Parse the nested array; map `jobUrl = apply_url` unmodified (fall back to `url`), `id = web3career-<id>`, `isRemote = remote === true || location says remote`, `skills = tags`, `datePosted = toDateOnly(postedAt)` when it parses, compensation from the `salary` string only through an existing shared salary parser (the numeric `salary_min/max` fields no longer exist).
5. Make sure the token never reaches a log line or a diagnostic: the HttpClient's redacted logging must cover the `token` query parameter (check before shipping).
6. Tests: a service spec with a fixture of the mixed array, a 401 test asserting the diagnostic reason, the no-token skip; remove the baseline line.
7. Assay side: the attribution rule binds whoever displays the link. Assay must render `jobUrl` without `rel="nofollow"` and without added query parameters; check before turning the token on.

Size: M-, about 1 day in Trommel plus the Assay link check.

#### Why RETIRE by default

- The owner decided on 2026-12-08 not to set keys for now, including the free US government APIs USAJobs and CareerOneStop (plan 10 Phase L, "Sources that never run in production for want of a key"). A web3/crypto niche board ranks below those for a US Assay deployment.
- Without a token the plugin can never return a job, so it is the same as retired, except that it errors on every search.
- removeIn 0.11.0 instead of 0.10.0 leaves one release for the owner to obtain a token and turn this into the KEY rewrite above instead of deleting the package.

#### Action

Add `[Site.WEB3CAREER]: { question: 'Q-163', removeIn: '0.11.0' }` with `// The API now needs a token (free, by sign-up); \`token=public\` redirects to the API page.`

---

### Verified vs inferred

Verified today (live or fetched): nodesk feed URL, status, item count, fields and dates; nodesk US feed 404; nodesk robots Content-Signal; iosdevjobs "no longer active" page; jobs.ac.uk plugin URL 500 and robots.txt; web3.career `token=public` 302; web3.career API docs (token, parameters, response shape, attribution terms).

Verified from the Internet Archive (dated): nodesk `/api/jobs/` never captured; nodesk listing page and terms (2026-04-19); iosdevjobs timeline (board until 2026-02-16, holding page from 2026-03-10, feed 404 from 2026-06-17); jobs.ac.uk feeds page (last 2022-05-18), plugin URL last 200 on 2022-10-04, search page without feed or JSON-LD (2026-07-19), JobPosting JSON-LD on a detail page (2026-08-15), terms (2026-11-07); web3.career API landing page (2026-11-12).

Inferred: nodesk's terms allow reading its advertised RSS feed (the terms forbid scraping and "means other than the interfaces provided"); jobs.ac.uk withdrew its feeds between 2022 and 2024; the web3.career token is free (the page says "Free access"; no price seen, the sign-up itself was not done); the HttpClient redacts query-string tokens (not checked).

---

## 2. Browser in Trommel's production image: research and recommendation (2026-12-08)

V = verified (code, file, or live request today). I = inferred.

### 1. Who uses a browser, when, and what happens without one

#### The pool
- `packages/common/src/browser/browser-pool.ts` holds a static singleton `BrowserPool` (V).
- `getBrowser()` (`:368-391`) runs `chromium.launch(DEFAULT_OPTS)` on first use. If the launch fails it resets `launching`, so **every search tries the launch again**. Nothing remembers that the browser is missing (V).
- `getPersistentContext()` (`:427-486`) calls `launchPersistentContext` for `headful: true` or `userDataDir` callers (V).
- `DEFAULT_OPTS` always passes `--no-sandbox --disable-setuid-sandbox --disable-dev-shm-usage` (`:309-317`) (V).
- Headful is honoured unless `EVER_JOBS_BROWSER_HEADFUL=false` (`:329-331`, `:850-858`). With headful on, a container with no display server cannot run those plugins (V for the code; I that headful fails without X).
- **No remote endpoint.** There is no `connect`, `connectOverCDP`, `wsEndpoint` or `executablePath` anywhere in `packages/` or `apps/`. Playwright 1.65.1 (lockfile; `package.json:70` `^1.58.2`, a runtime dependency) has no environment variable for a launch executable path. Its only override is `PLAYWRIGHT_BROWSERS_PATH`, a directory (grep of `node_modules/playwright-core/lib`) (V).
- `classifyScrapeError` maps "Executable doesn't exist|browserType.launch|…" to `browser_unavailable` (`packages/models/src/dtos/scrape-diagnostics.dto.ts:275-281`) (V).

#### Plugins

| Plugin | Uses the browser | Mode | Market (`source-markets.ts`) | Evidence |
|---|---|---|---|---|
| stepstone | always, browser only | headless | `DE` (`:87`): **not registered with `EVER_JOBS_MARKETS=US`** (0.9.0) | `stepstone.service.ts:51,58`; "StepStone scrape failed" via `logger.error` in its catch (V) |
| monster | after the JSON API returns 0 jobs or throws | stealth, headless | US (`:91`) | `monster.service.ts:52-67,149,178` (V) |
| careerbuilder | after cheerio returns 0 | stealth, headless | US (`:96`) | `careerbuilder.service.ts:38-53,110` (V) |
| dice | third step, after the API and then cheerio | headless | US (`:92`) | `dice.service.ts:132-170,271-306` (V) |
| simplyhired | after cheerio returns 0 | headless | US (`:97`) | `simplyhired.service.ts:60-67,123` (V) |
| wellfound | only with `WELLFOUND_FETCH_MODE=browser` (default `http`) | headless | GLOBAL (`:151`) | `wellfound.constants.ts:131-133`, `wellfound.service.ts:341-345` (V) |
| ats wellfound adapter | always | stealth | untagged | `wellfound_ats.service.ts:66` (V) |
| ats gusto-hosted | always | stealth **headful** | untagged | `gusto-hosted.service.ts:194` (V) |
| company: desktopmetal, truemetalsupply | always | stealth headful | untagged (company boards are never tagged) | `desktopmetal.service.ts:140`, `truemetalsupply.service.ts:92` (V) |
| company: changrobotics_ai, pulsespace, rdw, trossenrobotics | browser rendering (pulsespace only after its bundle strategy fails), retrying headful | stealth headful | untagged | `pulsespace.service.ts:101-120,217`, `rdw.service.ts:248`, etc. (V) |
| company: mundane_co, tiktok | always | stealth / plain | untagged | (V) |
| tesla | lazy `import('playwright')`, its own launch after HTTP fails; not the pool | headless, then headed | — | `tesla.service.ts:203-266` (V) |
| tesla-playwright, ats kula_ai | their own `chromium.launch`, not the pool | — | — | CRAWL_POLICY §20 (V) |

#### Cost of the missing browser today
- Monster, CareerBuilder, Dice and SimplyHired catch the launch error inside `scrapeWithPlaywright`, log it at **ERROR** (`Monster Playwright scrape failed: …`, `monster.service.ts:178`), return `[]`, and report the **HTTP step's failure** (`blocked`) as the source's diagnostic (`monster.service.ts:67`) (V). The source row is therefore already right. Only the log line is noise.
- StepStone returns `browser_unavailable` and logs at ERROR (V).
- Time wasted: Playwright checks that the executable exists before it spawns anything, so the failure takes milliseconds. The fan-out worker is held only for the HTTP step that ran before it (I: not measured, but no network or spawn happens).
- With `EVER_JOBS_MARKETS=US` on 0.9.0, StepStone is not registered, so the line in plan 10 (`StepStone scrape failed …`) should disappear. The two remaining per-search browser ERROR lines are Monster and CareerBuilder, which the plan measured as the only ones reaching the fallback (V for the code; the log observation is the plan's, line 105).

### 2. Would a browser yield jobs for a US deployment?

#### Ownership (V, Wikipedia page last edited 2026-11-07)
- Monster and CareerBuilder merged in September 2024 and filed for Chapter 11 on 2025-06-24.
- BOLD bought the job boards for $28.4 M; the sale closed 2025-07-31 / 2025-08-01.
- Both sites still run.

#### robots.txt (one GET per site today, with the honest Trommel UA) (V)

| Site | Front end | Answer | What it means for the browser fallback |
|---|---|---|---|
| monster.com | AWS CloudFront + istio-envoy | 200 | `Disallow: /jobs/search?` is in the `*` group. The fallback navigates to `https://www.monster.com/jobs/search?q=…&where=…&page=1` (`monster.constants.ts:9`, `monster.service.ts:152-155`). **Production runs `EVER_JOBS_CRAWL_ROBOTS_TXT=respect`** (`docs/plans/2026-12-07-description-skills-findings.md:9`, `docs/log.md:587`), so `BrowserPool.navigate` would refuse it with `RobotsDisallowedError`, *after* Chromium had launched. |
| careerbuilder.com | CloudFront + istio-envoy (the same BOLD stack) | 200 | `Allow: /jobs-*`, `/job-details/*`; `/job-listings/search?*page=*` disallowed. The fallback URL `/jobs?keywords=…&location=…` is not plainly matched by the lines I saw. The full file was not kept, so robots status is **I: probably allowed**. |
| simplyhired.com | Cloudflare (`__cf_bm` cookie) | 200 | `/search` is not disallowed (`/serp` is). |
| dice.com | nginx | 200 | `Disallow: /jobs?q*`. Dice's HTML and browser fallbacks use `/jobs?q=`, so under `respect` both fallbacks are refused. Its API host is separate, and the API path returns jobs. |
| wellfound.com | Cloudflare | 200 | `Disallow: /search`. Not a browser question (HTTP mode by default). |
| stepstone.de | AWS API Gateway | 200 | `Disallow: /jobs/*?*`. Out of US markets anyway. |

#### Anti-bot evidence already in the repo (V, `docs/questions.md:1579-1598`, live A/B on 2026-09-25)
- **careerbuilder, monster**: "DataDome captcha with the honest UA; with the declared UA the pages load but the parser finds 0 jobs (broken regardless)".
- The browser path does not change the identity. Neither plugin opts in to `userAgentMode: 'plugin'` (grep shows only simplyhired and dice declare a `crawl` manifest), so under `identify` the browser context sends the configured Trommel UA (`resolveBrowserUserAgent`, `browser-pool.ts:101-115`). The browser would announce itself as a bot to DataDome and get the same captcha (I, strongly supported).
- Monster's own fallback says so itself: `TODO: Validate selectors against live Monster rendered DOM` (`monster.service.ts:171`).
- Dice and simplyhired return jobs over HTTP in production (plan 10 line 105). Neither needs the browser.
- I did not drive a browser against any site, so "the browser yields 0 for Monster and CareerBuilder" is inferred from the A/B above, robots.txt and the UA logic. It was not measured end to end.

**Conclusion (I, strong):** in a US deployment with `robotsTxt=respect` and the honest UA, a browser adds no jobs.
- Monster: robots refuses the URL. Even without that, DataDome plus selectors that were never validated.
- CareerBuilder: DataDome, and a parser that finds 0 jobs even when the page loads.
- Dice: robots refuses the fallback URL, and its API already works.
- SimplyHired: HTTP already works.
- The headful company and ATS boards would additionally need `EVER_JOBS_BROWSER_HEADFUL=false` or a display server.

### 3. Options and costs

#### (a) Install Chromium in the image
- **The runtime image is `node:26.14.0-alpine`** (`Dockerfile:61`) (V).
- Playwright's downloaded Chromium and headless-shell builds are glibc builds for Debian and Ubuntu. Alpine (musl) is not a supported host, so `npx playwright install --with-deps chromium` does not work there (I: from Playwright's published support matrix; not run here).
- **Option a1: switch the runtime stage to `node:26-bookworm-slim` / `trixie-slim`** and install `chromium-headless-shell` (Playwright 1.65.1 pins revision 1255, Chromium 159.0.8154.6, `node_modules/playwright-core/browsers.json`) (V). Costs:
  - The base changes. `better-sqlite3` gets a glibc prebuild, and the Prisma engine changes from musl to debian-openssl-3. Both are rebuild-and-test items.
  - Size: about 280 MB (Q-028's figure), or less with headless-shell only plus its apt dependencies (I).
  - Both architectures: Playwright publishes linux-arm64 builds for Chromium and headless-shell (I).
- **Option a2: `apk add chromium`** plus a new `executablePath` option in `BrowserPool`. The pool has no such option today, so this needs code (V). Alpine's Chromium version will not track Playwright 1.65's expected revision, and Playwright supports only its bundled builds or branded Chrome channels (I).
- **Memory:** headless-shell is about 100–200 MB per browser process plus roughly 50–100 MB per context. Two stealth contexts at once (Monster, CareerBuilder) adds roughly 300–500 MB at peak (I). Production used 363 MiB of a 2 GiB limit (V, plan 8 findings), so it fits.
- **Security:**
  - The pool already runs with `--no-sandbox` (V). The container runs as `node` (`Dockerfile:78`) (V).
  - A browser rendering hostile, untrusted pages without Chromium's sandbox, inside the pod that holds the API keys, widens the attack surface. Re-enabling the sandbox needs a seccomp profile or user namespaces in Kubernetes (I).
  - The egress guard for browser pages is best effort only: DNS rebinding, in-browser redirects and sub-resources are not checked (CRAWL_POLICY §20) (V).
- **Payoff:** about zero jobs in the US deployment (section 2).

#### (b) A separate browser service (browserless, or Playwright `run-server`) over WebSocket or CDP
- Not supported today. There is no remote endpoint in `BrowserPool` (V).
- It would need:
  - an env var such as `EVER_JOBS_BROWSER_WS_ENDPOINT`, with `chromium.connect()` (a Playwright server, whose version must match 1.65) or `connectOverCDP()`;
  - a separate path for persistent and headful contexts, which cannot be created over `connect`;
  - another pod of roughly 1 GiB.
- The DNS pre-check would run in the Trommel pod while the browser resolves names in another pod, which weakens the guard further (I).
- More moving parts than (a), and the same zero payoff.

#### (c) No browser: report it once and skip the fallback cleanly
- Add `BrowserPool.isInstalled()`: a memoized check of `chromium.executablePath()` with `existsSync`, or remembering the first ENOENT launch failure so the launch is not retried on every search. Log one WARN at boot or first use that lists the browser sources.
- In the fallback plugins, skip `scrapeWithPlaywright` when no browser is installed. The source row keeps its real HTTP reason (`blocked`), and the per-search ERROR line goes away.
- Browser-only plugins (StepStone, gusto-hosted, the company boards) return `browser_unavailable` without an ERROR, or are reported as `not_registered` with detail "no browser installed".
- Size: one shared helper plus the 2 US fallback plugins (Monster, CareerBuilder) for the minimum, or all 16 pool users for the complete version. It fits with plan 10's line 106, which moves expected refusals from ERROR to WARN.

#### (d) Retire the plugins that only work with a browser
- Browser-only: StepStone (already outside the US markets), the gusto-hosted and wellfound ATS adapters, and 8 company boards.
- Monster and CareerBuilder are not browser-only, but both paths are broken (2026-09-25 A/B). This is the owner's call (plan 10 Phase L "fix or retire"), separate from the image question.

### 4. Recommendation

1. **Do not ship a browser in the image.** It means a base-image change (Alpine to Debian), about 280 MB, a sandbox-less Chromium in the API pod, and a measured payoff of nothing for a US deployment that respects robots.txt and sends the honest UA.
2. **Smallest change that helps:**
   - (c) in `BrowserPool`: detect once that no browser is installed, warn once, and stop relaunching on every search;
   - make Monster and CareerBuilder skip their Playwright fallback when the browser is absent, which removes the two per-search ERROR lines.
   - StepStone's ERROR line already disappears with 0.9.0's `EVER_JOBS_MARKETS=US`; confirm it in the first log read after the deploy.
3. **Put Monster and CareerBuilder on the plan 10 "fix or retire" list.** They fail every search over HTTP (DataDome 403), and a browser cannot fix that under the current crawl policy.
4. **Revisit a browser only** if a non-US market or a company board that needs one becomes wanted. Then prefer (a1): a Debian runtime with `chromium-headless-shell` and `EVER_JOBS_BROWSER_HEADFUL=false`, built as a separate `-browser` image variant so the default image stays slim, in line with Q-028's "opt-in" stance.

### Open items not checked
- The complete CareerBuilder robots.txt: one GET was made, but the body was not kept.
- Whether any company or ATS browser board is in production's default fan-out. Plan 10 says none reached the browser in three searches.
- Playwright's current Alpine stance and arm64 headless-shell availability: web search failed (cancelled), so these rest on prior knowledge.

---

## 3. Trommel's noisy production error log: findings and proposal

Date: 2026-12-08. Repo state: `develop` at d1ce9ee8c (0.9.0). Read-only investigation.
Marks: **[V]** verified in code at the cited line, **[I]** inferred.

### 1. Root cause in one paragraph

The fan-out already logs a refusal at `warn`. The 40 ERROR lines come from the plugins, which log before
the fan-out sees anything. About 1,948 of 1,967 plugins catch every error in `scrape()`, call
`this.logger.error(...)`, and **resolve** with `new JobResponseDto(jobs, classifyScrapeError(err))`. [V]
Because they resolve, `JobsService.scrapeOne`'s catch block (which demotes robots, circuit-open and
deadline to `warn`) never runs for them. It then logs `"<site>: found 0 jobs"` at info. So a
robots.txt refusal or a 403 reaches the log as `"<Name> scrape failed: …"` at ERROR. [V]
Upstream `ever-co/ever-jobs` has the same `error`-on-throw line in its `jobs.service.ts`
(`upstream/develop` lines 1654, 1658) and the same plugin pattern, so this is inherited. [V]

### 2. Every place a per-source outcome is logged during a search

#### apps/api/src/jobs/jobs.service.ts [V]

| Line | Level | When | Per search? |
|---|---|---|---|
| 565, 572 | log / debug | the selected sources list | once / per source (debug) |
| 835 | warn | `<site> not registered: <detail>` (retired, disabled, not registered) when the request named it | per named site |
| 841 | warn | `<site> not registered: outside the markets` when the request named it | per named site |
| 847 | debug | list mode skipped a keyword-required source | per source |
| 1058 | error | `fan-out worker failed` (our bug) | rare |
| 1227–1262 | log / warn | park summary, deadline skipped / aborted, caller gone, job ceiling | once per search |
| 1315 | warn | `Incomplete crawl (...)` | once per search |
| 1409 | log | `Total aggregated jobs` | once per search |
| 1743 | debug | caller timeout replaced | per source |
| **1795** | **log** | `Starting search for <site> (retries=…, backoff=…, maxPerHost=…, minIntervalMs=…)` | **every source** |
| **1821** | **log** | `<site>: found N jobs`, also when the plugin resolved with a failure diagnostic | **every source that resolved** |
| 1834 | debug | aborted while parked (caller gone) | per source |
| 1840 | warn | `<site>: skipped (circuit open)` | per tripped source |
| 1843 | warn | aborted at the search deadline | per source |
| 1848 | warn | `refused by robots.txt`, **only when the plugin threw** | rare in practice |
| **1850** | **error** | `<site> search failed: …` for every other **thrown** error | per throwing source |

`settledDiagnostic` (line 509) builds the per-source row from the resolved `diagnostics`. It does not log. [V]

#### Plugins (`packages/plugins/`, 1,967 packages) [V]

- `this.logger.error(` appears 1,973 times in 1,949 non-test files across **1,948 plugins**. Grouped by message shape:
  - about 830 `"<Company> scrape failed: ${err.message}"` (the hand-written and scaffolded company boards, e.g. `source-company-zoom/src/zoom.service.ts:75`, which then returns `classifyScrapeError(err)` at :80);
  - about 149 `"<ATS> scrape error for <tenant>: …"` and 103 `"<Board> scrape error: …"`;
  - **700** `"<ATS> source plugin is not registered; cannot scrape <Company>"`: delegating company plugins whose backend is missing from the registry (e.g. `source-company-supabase/src/supabase.service.ts:48`), which return `not_registered`;
  - 23 `"<Company> scrape failed [${diagnostics.reason}]: …"` (e.g. `source-company-desktopmetal/src/desktopmetal.service.ts:117`): these already know the reason but still log at error.
  - No plugin throws again after logging the error. Each one resolves with diagnostics.
- `classifyScrapeError` or `diagnostics` appears in the services of 1,264 plugins.
- Per-search INFO noise from plugins: 4,121 `this.logger.log(` calls in `*.service.ts` (`"Zoom: scraped N jobs"`, `"StepStone: navigating to …"`).
- The ERROR text comes from scaffold templates: `scripts/scaffold-company-source.ts`, `scaffold-{ashby,lever,workable,recruitee,smartrecruiters,ats-delegate}-company-source.ts`. Codemods for these patterns already exist: `scripts/codemod/canonical-swallow-diagnostics.ts` and `delegating-diagnostics.ts`. [V]
- `source-stepstone/src/stepstone.service.ts:79` logs `StepStone scrape failed: browserType.launch: Executable doesn't exist …` at ERROR. `classifyScrapeError` maps that text to `browser_unavailable` (`scrape-diagnostics.dto.ts`, browser regex). [V]

#### Missing API key (15 plugins) [V]

Example: `source-careeronestop/src/careeronestop.service.ts`. The constructor logs once with the key name and a sign-up URL (around line 48), and `scrape()` logs `Skipping CareerOneStop search — API key not configured` on every search (:58), then returns `new JobResponseDto([])` **without a diagnostic**. The source therefore appears as `empty`, not as "not configured". The same applies to authenticjobs, findwork, jobtechdev, arbeitsagentur, francetravail, talroo, reed and others (`grep "not configured"`). `source-ats-homerun:37` warns `No HOMERUN_API_KEY found in environment`.

#### packages/common [V]

- `http/http-client.ts:1618`: **warn on every retry attempt** (`<request> failed 503, retry 1/2 in …ms`). Lines 1601 and 1887 log at warn when a `Retry-After` is over the maximum (the host is cooling down). 1898+ debug for back-off.
- `http/crawl/robots.ts:308` warns when robots.txt answers with a Retry-After over the maximum. `:425` warns once per origin (latched by `entry.warnedCost`) when a robots.txt is too costly to evaluate. A refusal itself is not logged: it is thrown as `RobotsDisallowedError` / `RobotsUnreachableError`.
- `http/crawl/egress-guard.ts:378` warns on a refused private address.
- `browser/browser-pool.ts:709,854,928,940` warn about navigation Retry-After, headful, the context cap and a closed context.
- Circuit breaker (`packages/plugin/src/circuit-breaker/circuit-breaker.service.ts`) logs state transitions at warn/log (297, 302, 534, 560, 567) and once at MAX_SITES (504). It is **neutral** to robots refusals (around lines 95–169 inspect `diagnostics.reason`).

#### Log level filter [V]

`apps/api/src/main.ts:20` passes `resolveLogLevels(process.env)` (Spec 10030). `LOG_LEVEL` is unset in `trommel.env.example:202`, so every level is printed.

### 3. Reason codes and their classification

`ScrapeReason` (`packages/models/src/dtos/scrape-diagnostics.dto.ts`): `ok, empty, blocked, browser_unavailable, fetch_error, timeout, bad_input, circuit_open, partial, not_registered, rate_limited, robots_disallowed, robots_unreachable, unknown`. There is no reason for a missing key. [V]

| Reason (and how it arises) | Class | Proposed level | Why |
|---|---|---|---|
| ok, empty | normal | debug | the summary line counts them |
| not_registered: retired / disabled / outside markets / list-mode skip | expected (operator chose it) | debug | the configuration says so |
| not_registered: delegate backend missing from registry (700 plugins) | **actionable, our bug** (wiring) | error, once per process per site | never fixes itself |
| *(missing key, today reported as empty)* | expected, persistent | warn **once at startup** (exists already), debug per search | the operator decided (plan 10 L, owner 2026-12-08) |
| robots_disallowed | expected (policy) | warn, deduplicated | the site's rule |
| robots_unreachable | expected, transient | warn, deduplicated | site availability |
| rate_limited (our limiter or Retry-After) | expected (policy) | warn, deduplicated | we are pacing ourselves |
| circuit_open | expected (breaker already logged the trip) | debug per search | the transition lines at 297/560/567 are the signal |
| blocked (401/403/407, captcha, challenge) | expected (anti-bot) | warn, deduplicated | not fixable per search. A 401 on a keyed API is actionable, but the detail shows it |
| browser_unavailable | expected in this image (Q-028), persistent | warn once per process, then debug | the deployment fact never changes per search |
| timeout (per request, not the deadline) | ambiguous | warn, deduplicated | slow host. The deadline abort already logs at warn per search (1843), so make that debug and keep the one-line deadline summary (1230/1242) |
| partial | degraded | warn, deduplicated | some jobs came back |
| fetch_error with 429 in detail | expected | warn, deduplicated | the host throttled us |
| fetch_error (5xx, DNS, reset) | **actionable** if it persists | error, deduplicated | board down or our network |
| bad_input (404/410/400, a dead slug; egress refusal) | **actionable** (fix or retire the board, as Spec 10035 found) | error, deduplicated | persistent until someone edits the plugin |
| unknown (TypeError from parsing after a 200, anything else) | **actionable, likely our bug** | error, deduplicated | a parser broke |
| fan-out worker failed (1058) | **our bug** | error, always | — |

"Deduplicated" means the first occurrence of each `(site, reason)` within a window (1 h, configurable) logs at the mapped level. Repeats inside the window log at debug. The per-search summary still counts them.

### 4. Proposal

**One place decides the level: the fan-out, after the source settles.** It already has the final
`diagnostics` for both resolved and thrown results (`settledDiagnostic`, jobs.service.ts:509).

1. **`logSourceOutcome(site, reason, detail)` in `apps/api/src/jobs/`**: a small module (for example
   `source-outcome-log.ts`) holding a `Record<ScrapeReason, 'debug'|'warn'|'error'>` (the table above),
   special cases for `not_registered` and for a 429 `fetch_error` decided on `detail`, and a bounded
   `(site,reason) → lastLoggedAt` map (an LRU capped at the catalogue size) for the time-window deduplication. One line per non-ok source:
   `<site>: <reason> — <detail≤300>`. Call it from the place where `settledDiagnostic` builds rows
   (around jobs.service.ts:1304), and remove the level choice from `scrapeOne`'s catch (1832–1851). Keep the
   metrics status logic there.
2. **The plugins stop logging the final failure at error.** Change it to `debug` (they keep their context name
   for anyone who turns on debug). Use a codemod in `scripts/codemod/`, keyed on the three message shapes above,
   plus the 7 scaffold templates, so new plugins follow. That touches about 1,948 plugin files mechanically.
   The plugin suites run in CI shards, and the type check runs locally. **Alternative without the codemod:**
   a shared `logScrapeFailure(logger, label, diag)` in `@ever-jobs/common` that picks the level. It touches the same
   files, so it is no smaller, and it splits the level policy across two places. Not recommended.
   The 700 delegate "not registered" errors become a startup check, because the registry is complete at bootstrap
   (`plugin-policy.bootstrapper.ts` already runs then): one error listing the missing backends, and debug per search. [I: that
   the registry is complete by `onApplicationBootstrap`]
3. **Persistent conditions logged once per process:**
   - Missing key: keep the constructor warning and turn the per-search `warn` into `debug`. Checked [V]:
     **do not** have the plugin return `not_registered`. A `not_registered` row that a plugin reports after it ran
     counts as failed and lands in `problemSources` (`search-completeness.ts:87-93,134,179-180`). That would add
     about 13 "failed" sources to every Assay sync. The right place is selection: an optional
     `IScraper.unavailable?(): string | undefined` (or a registry flag set from the constructor check), tested next to
     the markets check at jobs.service.ts:839. The source then gets a request-level `not_registered` row with the detail
     `missing credentials (X_API_KEY)`, which is not counted, like a retired or outside-markets site (Spec 10022).
     This is a plugin-contract change and needs a spec. Until then the source keeps reporting `empty`, which is
     inaccurate but harmless to Assay.
   - Missing browser: a startup probe (`chromium.executablePath()` exists) that logs one warn naming the 16
     browser-capable plugins. After that, `browser_unavailable` is debug per search (the deduplication handles it even without the probe).
4. **Per-search info line, and the per-source info lines become debug:**
   - `Starting search for X (…)` (1795) and `X: found N jobs` (1821) become `debug`. The plugin `logger.log` "scraped N
     jobs" lines are left alone, or the same codemod demotes them (optional; a second step).
   - Add one info line at the end of the fan-out, built from `summarizeSourceDiagnostics(perSource,'off').summary.by_reason`
     (already computed for the response):
     `Search: 152 sources in 41 s — ok 98, empty 14, blocked 12, robots_disallowed 8, fetch_error 3, bad_input 4, unknown 1; actionable: jobsacuk(bad_input), nodesk(bad_input), …`.
     List at most 10 actionable sites by name.
   - The HttpClient retry warn (`http-client.ts:1618`) becomes `debug`. The final outcome line covers it. Keep the cool-down
     warns (1601, 1887), which are policy events worth seeing.
5. **Unchanged:** `diagnostics` / `per_source` / `summary.by_reason` in the HTTP response, and the NDJSON end line's
   `problemSources` / `problemSourcesTotal`. Assay reads only the end line's `problemSources[{site,reason}]`,
   `problemSourcesTotal`, `complete` and `stopReason` (`assay/packages/jobs-api/src/stream.ts:36-76,133,218-219`;
   consumed by `assay/packages/triggers/src/ingest/run-sync.ts`). It reads no log lines. [V] The logging changes (A, B)
   change no response. The selection-time missing-key change turns the `empty` rows of those 15 sources into
   uncounted request-level `not_registered` rows. Neither kind is a problem source (`empty` is in `NOT_FAILED`,
   `search-completeness.ts:134`) [V], so Assay's end line is unchanged.

#### Line count, typical production search

Production facts from the plan (home-cluster, 0.8.0): about 40 failing sources per search, and 9–13 missing-key WARNs.
The number of sources per Assay search was not measured here; call it S. [I]

| | Before | After (steady state, after the first search in the window) |
|---|---|---|
| ERROR | ~40 (plugin catch) + Monster/CareerBuilder/StepStone browser errors | 0 to a few: only a `(site, reason)` new in the window, of an actionable reason |
| WARN | ~13 missing key + HttpClient retries (1 per retry, could be dozens) + circuit/deadline per source | the first occurrence of each expected `(site, reason)` per window, otherwise 0 |
| INFO (per source) | 2 from jobs.service (1795, 1821) + 1–3 from the plugin ≈ 3–5·S | 1 summary line (plus the plugin's own, until a codemod demotes those) |
| First search after start | — | about 40 lines at warn/error (each pair once), then quiet for the window |

For S≈150 [I], that is roughly 500–800 lines per search before and about 1–5 after (with plugin info demoted) or about 1–5 plus ~1.5·S (without).

### 5. Practice elsewhere (brief) [I]

NestJS's `Logger` has levels but no rate limiting. The usual practice is to pick the level by what the operator can act on, and to collapse per-item lines into a
summary per unit of work (as Spring Batch, Scrapy's end-of-crawl stats and Kubernetes' event deduplication do).
Scrapy logs robots refusals at DEBUG (`Forbidden by robots.txt`) and its stats count them. That matches putting
`robots_disallowed` at warn the first time and in the counts after. Upstream ever-jobs has no remedy to port: same code.

### 6. Suggested scope split

- Spec A (small, central): `source-outcome-log.ts` and its tests; demote 1795/1821/1834–1851 and http-client 1618; add the summary line;
  the browser startup probe. Without B, plugin ERRORs remain. **A alone does not fix the reported symptom.**
- Spec B (mechanical): a codemod for the plugin catch `logger.error` → `debug` in about 1,948 plugins and 7 scaffolds; the startup check for
  the delegate registry. This is what removes the 40 ERRORs.
- Spec C (contract change, 15 plugins): skip at selection when credentials are missing → uncounted request-level `not_registered` row; per-search warn → debug.

### Open questions

- Deduplication window default: 1 h? (rec: 1 h, env `EVER_JOBS_SOURCE_LOG_DEDUP_MS`, 0 turns deduplication off.)
- `bad_input` (dead board 404) at error or warn? (rec: error, deduplicated. It is actionable, as Spec 10035 showed.)
- Demote the plugins' own `logger.log` "scraped N" lines in the same codemod? (rec: yes, a separate commit.)
- Missing key: selection-time skip (Spec C) now, or only demote the warn? (rec: demote now in B, and do C when someone touches the contract. A plugin-reported `not_registered` would count as failed.)

---

## 4. Country data: researched decisions for plan 10 Phase L (2026-12-08)

Repo: `washplant/trommel` at `d1ce9ee8c` (0.9.0 released). Read-only; no repo files changed. Two scratch scripts ran library code from `@ever-jobs/common` through ts-node (no network): `scan-country-lists.ts` and `probe.ts` / `probe2.ts` in (a scratch folder, not kept). Two web fetches: Google's JobPosting docs and the USAJOBS Search API reference.

### The lens: what Assay's US filter does with a job's country

`assay/packages/triggers/src/ingest/country-filter.ts:29-48` (read): Assay collects ISO2 codes from `location.country`, every `locations[].country` and `countryCode`. It drops a job only when **at least one country is recognised and none is allowed**. A job with no recognised country is **kept**. It reads no city, state or text.

Consequences used throughout:

- Adding a country to a job that already has one can only move it from dropped to kept (if the added one is US) or leave it.
- Adding countries to a job that has none can move it from kept to dropped, but only if every added country is non-US. That is the correct result.
- A board that never sends a country is "keep everything" under the US filter, whatever its audience.
- The only harmful case today is a US-eligible job whose recorded countries are all non-US: a US site hidden behind a non-US first entry, or a US country lost while parsing.

Assay syncs the categories `job-board, niche, regional, remote, government, freelance` (keyword runs) plus `company` (full runs). It never syncs `ats` (`assay/packages/triggers/src/ingest/config.ts:19-40`, read). Fixes that only touch ATS adapters do not reach Assay.

---

### Item 1: JSON-LD `applicantLocationRequirements` in `parseJobPostingLd`

#### Google's documentation (verified, fetched 2026-12-08)

Source: https://developers.google.com/search/docs/appearance/structured-data/job-posting

- `applicantLocationRequirements` (type `AdministrativeArea`, a recommended property) is "the geographic location(s) in which employees may be located … for the Work from home job". It "is required if applicants may be located in one or more geographic locations and the job is 100% remote."
- `jobLocationType: "TELECOMMUTE"` is for jobs that are "remote 100% of the time". Such a job "must specify a minimum of one country … using `applicantLocationRequirements` (preferred), or a default to the country of a `jobLocation`". If a remote job has no `applicantLocationRequirements`, "Google shows the job to anyone in the country specified in `jobLocation`".
- `jobLocation` is not required when `applicantLocationRequirements` is present.
- Documented shapes:
  - one object, `{"@type":"Country","name":"USA"}`;
  - an array of `{"@type":"State","name":"Michigan, USA"}` objects (a state followed by its country after a comma);
  - a Canada example combined with a Detroit `jobLocation`: on-site in the US, or remote from Canada.
- The page footer did not show a "last updated" date in the fetched text. The plan's "updated 2026-09-08" is not re-verified.

#### Current code (verified)

- `packages/common/src/utils/jsonld.ts:253-271`: `mapJobPosting` reads `jobLocationType` only as `remote: boolean` (`:267`) and never reads `applicantLocationRequirements`.
- `packages/plugins/source-jobsbylevel/src/jobsbylevel.helpers.ts:597-610`: `countryFromRequirements` runs on the raw node in `parseDetailPage` (`:617-651`, sets `countryCode` at `:645`). It accepts **only 2-letter codes** through `normaliseCountryCode` (`:139-146`). "USA", "United States", "Czech Republic" and "Michigan, USA" return null. Lifting it unchanged would miss Google's own example value "USA".
- The name resolver already exists in common: `canonicalCountryName` / `normalizeCountryOnly` (`packages/common/src/utils/location-parser.ts:909-938`) accept names, aliases, alpha-2 and alpha-3.
- **15 plugins** call `parseJobPostingLd`: jobsbylevel, ats-prismhr, company-rdw, ats-breezyhr, simplifyjobs, ats-gusto-hosted, simplyhired, ats-kula_ai, jsonld, ats-paylocity, ats-workatastartup, linkedin, dice, wellfound, ats-jobvite. Two more call `jobPostingLdFromNode`: ats-paycom and company-wercomfg.
- What each one takes from the JSON-LD:
  - Description, date or salary only, never a location: dice (`dice.detail.ts:62-72`), wellfound (`wellfound.detail.ts:64`), simplifyjobs (`simplifyjobs.detail.ts:106-107`), linkedin (`linkedin.parser.ts:221-222`).
  - `locations[0]` only: simplyhired (`:421`), jobvite (`:228`), prismhr (`:278`), wercomfg (`:203`).
  - Every location: gusto-hosted (`:282-291`), rdw (`:535-544`), jsonld (`:108`), workatastartup (`:289`), kula_ai (`:423`).
- Of those, Assay reaches **simplyhired** (`job-board`, `locations[0]`) and **company-rdw** (`company`). jsonld does nothing without `companyUrl` (`jsonld.service.ts:51-53`), and Assay sends none.

#### Fixtures (verified, `grep -rl applicantLocationRequirements packages`)

7 values in 4 plugins, each **one country**:

| Plugin | Fixture | Value | `jobLocationType` |
| --- | --- | --- | --- |
| jobsbylevel | `jobsbylevel-detail.html` | `{"@type":"Country","name":"GB"}` | TELECOMMUTE |
| dice | `detail-069d7cdc`, `detail-89a13bad`, `detail-a055a90a` (2026-12-07) | `{"@type":"Country","name":"USA"}` ×3 | TELECOMMUTE on 1 |
| wellfound | `detail-5243535`, `detail-5243570` (2026-12-07) | `{"@type":"Country","name":"United States"}` ×2 | TELECOMMUTE |
| 4dayweek | `job-page.bloomreach.jsonld.2026-12-08.json` | `[{"@type":"Country","name":"Czech Republic"}]` | TELECOMMUTE |

- 4dayweek does not call the shared parser. It maps its API's country fields (`fourdayweek.service.ts:106-108`).
- dice and wellfound read only the description from their detail pages.
- **No fixture of a plugin that maps JSON-LD locations carries the property**, so no recorded job's country changes.
- Two plugins already read the property themselves: vivahr (`vivahr.types.ts:113`) and snaphunt (`snaphunt.service.ts:243`).

#### Design

1. Add `applicantLocations: JobPostingLdLocation[]` to `JobPostingLd` and do not merge it into `locations`. `jobLocation` is where someone works; the new field is where an applicant may live. Plugins that map every location would otherwise list eligibility countries as job sites, and `locations[0]` readers would change on pure-remote jobs.
2. Reading an entry:
   - a string, or an object's `name` or `addressCountry`, goes to `canonicalCountryName`;
   - for `@type` `State` or `AdministrativeArea` with a comma, the tail is the country and the head is the region;
   - unresolved values ("Worldwide", "Anywhere", "Remote") are skipped.
3. Dedupe by country. Cap at the posting address cap (`MAX_JSONLD_ADDRESSES_PER_POSTING = 100`, `:153`) and spend from the page budget (`:154`): Himalayas-style lists run to 52 countries, and an uncapped array is the same denial-of-service shape the address cap closed.
4. jobsbylevel switches `countryFromRequirements` to the shared field: it then accepts names too, and its duplicate reader goes away.
5. Plugins opt in one at a time by appending country-only `LocationDto`s when `ld.remote`, after their sites so `locations[0]` and `location` stay as they are. First candidates are rdw and simplyhired, which Assay syncs. simplyhired is US-tagged, so its gain is nil for a US filter.

#### Size and risk

- Size: common reader plus tests, about 60 lines; jobsbylevel lift, about 10; each opt-in, about 5 lines plus one test. S.
- Risk with no opt-ins: none (a new field). With opt-ins: `dedupKey` and `canonicalJobId` change once for non-remote jobs that gain entries. Remote ones map to the `remote` bucket (L3).

#### Recommendation

**Do the shared field and the jobsbylevel lift (S, no behaviour change except jobsbylevel accepting names). Defer each plugin opt-in, gated on Assay's G13 samples** showing a dropped job from simplyhired or rdw (or a new JSON-LD plugin Assay syncs) whose page names US applicants. Recorded data shows zero affected jobs, and the four plugins whose fixtures carry the property either do not use the shared parser for location or already get the country elsewhere.

---

### Item 2: single-plugin mappings

Each line reference was checked at HEAD.

#### usajobs (`source-usajobs`, tagged US, category `government`)

- **Line reference holds:** `usajobs.service.ts:209-214` builds `location` from `PositionLocation?.[0]` and sets no `locations`.
- **API shape verified** (https://developer.usajobs.gov/api-reference/get-api-search): `PositionLocation` is an array of `{LocationName, CountryCode, CountrySubDivisionCode, CityName, Longitude, Latitude}`, and `CountryCode` is a **full name** ("United States"), which the parser resolves.
- **Fixtures:** none. Only `__tests__/usajobs.crawl.spec.ts` exists.
- **Production:** does not run, for want of a key (plan 10 Phase L, line 107; the owner said "none for now").
- **Fix:**
  - map every `PositionLocation` into `locations`, capped;
  - set `location` to the first entry whose `CountryCode` resolves to US, else `[0]`;
  - record a fixture with one multi-location job, US second.
- **Size:** S (about 20 lines plus a fixture and a test).
- **Risk:** low; `dedupKey` changes once for multi-site jobs.
- **Recommendation:** **defer, gated on the owner setting `USAJOBS_*` keys**. It is the only item here with a known US-loss mechanism (an overseas-first posting lists a US site second and Assay drops it), but it costs nothing while the plugin never runs. Do it in the same change that turns the key on.

#### simplyhired (US, `job-board`)

- **Holds:** `simplyhired.service.ts:420-428` (`locationFromPosting` takes `locations?.[0]`).
- **Fixtures:** the two spec files, one `jobLocation` and no arrays.
- SimplyHired is a US site, so every site of a multi-site job is US, and taking only the first changes nothing under a US filter.
- **Recommendation: drop** as a country item. If it is ever wanted for completeness, take it with item 1's opt-in.

#### prismhr, jobvite (category `ats`)

- **Hold:** `prismhr.service.ts:278` and `jobvite.service.ts:228` take `locations[0]`.
- **Fixtures:** single `jobLocation` only.
- Assay never syncs `ats`, so there is no effect on the US filter.
- **Recommendation: drop** from the country plan. It is an ordinary completeness fix (S, 10 lines each) for some other time.

#### gusto-hosted: stale item

- `gusto-hosted.service.ts:282-291` already maps **every** JSON-LD site into `locations`, and `:428-430` sends them. This dates from upstream commit `9c1ccaaf3d` (2026-09-14, from `git blame`).
- **Recommendation: remove from Phase L.**

#### company-apple (`company`, untagged so global; synced in Assay's full runs)

- **Holds:** `apple.service.ts:91` (`r.locations?.[0]`) and `:102-108` (one `LocationDto`); `locations` is never set.
- The search sends `filters: {}` and `locale: 'en-us'` (`:46-53`), so results are worldwide.
- **No tests and no fixtures at all:** the package has only `src/`, `package.json` and `tsconfig.json`.
- **Fix:**
  - map every `AppleLocation` (`city`, `stateProvince`, `countryName`; `apple.types.ts:21-26`) into `locations`;
  - leave `location` as is, or prefer US;
  - add the package's first spec and a recorded fixture (one live POST to the search endpoint, honest UA).
- **Size:** S to M, because the test scaffolding is missing.
- **Risk:** low. The US-loss case is a posting that lists a non-US office first and a US one later. How often Apple does this is **not measured**: inferred from the array shape only.
- **Recommendation:** **defer, gated on G13 samples** showing an Apple job dropped while its page lists a US site. Capture the fixture first in any case.

#### wellfound (GLOBAL, `niche`)

- **Holds:** `wellfound.parser.ts:753` reads `acceptedRemoteLocationNames` only in `matchesPlace`. `:825-827` builds labels from `locationNames`, else `locations`. `acceptedRemoteLocationNames` is typed at `wellfound.types.ts:108`.
- **Fixtures (counted):**

  | File | Listings | With a non-empty `acceptedRemoteLocationNames` |
  | --- | --- | --- |
  | `jobs-feed.2026-12-07.json` | 6 | 3 |
  | `role-location.p1.2026-12-07.json` | 12 | 2 |
  | `role-remote.p2.2026-12-07.json` | 4 | 4 |
  | **Total** | **22** | **9** |

  Values of the 9:
  - "United States" ×6, one of them with "Eastern Europe" and "Vietnam";
  - "Texas, United States" ×1;
  - "New York City, New York" ×1 and "Atlanta, Georgia" ×1.
- **What wellfound sends today (probed):** `locationNames` are bare cities ("Austin", "San Jose", "Kansas City", "San Francisco"). `parseLocationList` gives **no country** for them, and "Louisiana" gives state LA with no country. So every recorded wellfound job reaches Assay with no country and is kept.
- **With the field appended** (when `remote`):
  - 7 of 22 recorded jobs gain the US (one also gains Vietnam);
  - none would be dropped;
  - a remote job that accepts only non-US countries would be dropped, which is correct.
- **Size:** S (append `parseLocationList(acceptedRemoteLocationNames)` entries after the site labels when the listing is remote, about 10 lines plus a test from the existing fixture).
- **Risk:** `dedupKey` changes once for those jobs (remote, so mostly the `remote` bucket, L3). Region labels ("Eastern Europe") add an entry with no country, which is harmless.
- **Recommendation:** **do (S)**. It is the one item with recorded jobs that gain correct countries, and it makes wellfound filterable instead of "keep everything".

---

### Item 3: comma lists of countries (L4)

#### Scan (verified, run 2026-12-08)

`scan-country-lists.ts` walked every `packages/plugins/*/__tests__/fixtures/*.json`. It took string values under location-like keys, plus any short string containing a comma: **6,017 distinct values in 1,498 plugins**. It kept the comma lists in which every part resolves through `normalizeCountryOnly`:

- **14 values in 13 plugins, all company boards.**
  - **12 repeat one country** ("Singapore, Singapore", "Hong Kong, Hong Kong SAR", "Guatemala, , Guatemala", "México, México", "Portugal, , Portugal", …). Today these parse correctly to one country; a names-based splitter without a repeated-part guard would mangle them.
  - **2 are genuine lists:** "Hong Kong, Singapore" (company-qube_rt, company-squarepoint). Today they give city Hong Kong, country Singapore. Neither involves the US.
- A wider grep over JSON, HTML and spec files for US, UK, Canada and similar lists found:
  - "US, UK, Singapore, Remote" ×2 and "US, UK, Remote" (company-reka);
  - "Americas (US, Canada, Latin America)" (company-electricair);
  - "Rio Rancho, New Mexico, United States" (ats-manatal), a site, not a list.
- The plan's "about 35 in about 8,000" figure counted differently (it probably included HTML and partial lists). Either way it is under 1%.

#### What happens today (probed with `parseLocationList`)

| Label | Today | Under a US filter |
| --- | --- | --- |
| "Canada, USA", "Canada, US", "Canada, United States", "UK, US", "Germany, United States", "India, United States", "Remote - Canada, USA", "Remote (Canada, US)" | city = first, country = **United States** | kept |
| "USA, Canada" | city "USA", country **Canada** | **dropped: the only harmful shape** |
| "US, UK, Singapore, Remote", "US, UK, Remote", "Americas (US, Canada, Latin America)" | city = whole text, no country | kept |
| "Peru, IN", "Norway, ME" | city/state, no country (Spec 1699 pins) | kept |
| "Singapore, Singapore", "Luxembourg, Luxembourg", "Jersey, UK" | one country | correct |

So the US filter loses a job only when a US name comes **first** in a two-part list followed by a non-US country. The recorded fixtures hold **zero** such labels.

#### Recommendation

**Keep gated** (L4 stands). The gate is concrete: Assay's dry-run logs up to 5 out-of-country samples per site (`ingestor.ts:160,443-452`). Act if any sample's location text is "US, <country>", "USA, <country>" or "United States, <country>".

If the gate trips, do **not** build the full territory table first. A **narrow rule** covers the whole US cost with almost no false-positive surface: when the head of a 2-part "City, Country" parse is itself a US name (US, USA, U.S., United States, America), emit both countries. No US place is named "USA", and the Spec 1699 pins and the territory cases do not have a US head. Size: S (one branch in `location-parser.ts` plus tests for the pins above).

The general names-based splitter with a repeated-part guard and a territory table (about 50 entries) stays **dropped** unless a non-US deployment needs it: the 2 genuine lists recorded are Asian.

---

### Item 4: boards with no country on any job

#### Which boards (verified from code at HEAD; extends the 2026-12-08 niche and other board reports)

A board is listed when its service never sets a country: `location` is `undefined`, `null` or `new LocationDto({})`, with no location parsing. The RSS-template plugins read only `title`, `description`, `link`, `guid` and `pubDate` (some also `category`).

| Board | `location` at HEAD | Tag | Audience (board report, conf.) |
| --- | --- | --- | --- |
| academiccareers | none | US | US-focused (med) |
| conservationjobs | `{}` (`:157`) | US | US plus an "International" facet (med) |
| ecojobs | none | US | US-focused (med) |
| higheredjobs | none | US | US-focused (med) |
| virtualvocations | `undefined` (`:184`) | US | US telecommute (med) |
| clojurejobs | none | untagged → global | global; home has "Outside of USA" filter |
| cryptocurrencyjobs | `{}` (`:175`) | untagged → global | global (high) |
| elixirjobs | `{}` (`:170`) | untagged → global | Europe-leaning; **production 500** |
| fossjobs | none | untagged → global | Europe-leaning (med) |
| golangjobs | `{}` (`:170`) | untagged → global | global; US/CA/Europe (high) |
| greenjobsboard | none | GLOBAL | undetermined |
| hackernews | none | untagged → global | US-heavy (med) |
| icrunchdata | `null` (`:188`) | untagged → global | US-focused (low) |
| larajobs | none | untagged → global | global (low) |
| opensourcedesignjobs | none | untagged → global | global (low) |
| pyjobs | `{}` (`:157`) | untagged → global | global (med) |
| pythonjobs | `{}` (`:170`) | untagged → global | global (high: Barcelona, Berlin, Denver, Hyderabad) |
| railsjobs | `{}` (`:170`) | untagged → global | US-heavy (high) |
| vuejobs | `{}` (`:157`) | untagged → global | global (high) |
| wordpressjobs | `{}` (`:170`) | untagged → global | global (med) |
| exa | `{}` (`:156`) | GLOBAL | US-weighted (med) |
| jobspresso | `undefined` (`:182`) | GLOBAL | global remote (med) |
| realworkfromanywhere | `{}` (`:170`) | GLOBAL | anywhere (med) |
| remotefirstjobs | none | GLOBAL | global remote |
| upwork | `{}` (`:336`) | GLOBAL | global freelance; **no key in production** |
| iosdevjobs | `{}` (`:189`) | GLOBAL | **feed 404 in production** |

That is 26 live boards: 5 US-tagged and 21 global or untagged. Not counted:

- djinni (UA), eurojobs (EU set) and infojobs (ES, city only), which `EVER_JOBS_MARKETS=US` already leaves out;
- drupaljobs and crunchboard, which are retired;
- snagajob (US), which sends city and state text but no country.

The plan's "about 15" undercounts.

#### Effect on a US filter

All their jobs reach Assay with no country, so all are **kept**, the non-US ones included. Assay's G13 samples cannot show these boards at all, because a job with no country is never "out of country". The Phase L gate ("revisit if Assay's samples show non-US jobs from them") can therefore never trip. Replace it with a per-site ingest count.

#### Options

- **Tag (market):** only removes or keeps a whole board per deployment.
  - The 5 US-tagged ones are already correct.
  - Tagging a global board US changes nothing for a US deployment.
  - Tagging a global board non-US would drop its US jobs, which is wrong.
  - **No tag change is useful.**
- **Default-country stamp:**
  - for the US-tagged five, stamping US changes nothing under Assay's rule (kept either way) and mislabels their occasional international jobs (conservationjobs, inferred);
  - for global boards it is wrong by construction.
  - **Drop.**
- **Real fix:** each plugin extracts the place its feed already carries. Probably the title or description for python.org ("Barcelona – Spain"), golangprojects and rubyonrails; probably `category` for jobspresso, fossjobs and cryptocurrencyjobs. **Inferred:** there are no fixtures, so each plugin needs a recorded feed first. Size: S each (about 20 lines plus a fixture), about 10 boards worth it.

#### Recommendation

**Drop the stamp; keep the tags as they are; defer per-plugin extraction with a new gate:** Assay's count of ingested jobs per site over 30 days (from its database, not its out-of-country samples). Do a board when its share is material (for example over 1% of ingested jobs) and its audience is global. Fix the plan's count (26, not about 15) and its gate wording.

---

### Summary table

| Item | Recommendation | Size | Risk | Gate |
| --- | --- | --- | --- | --- |
| 1 shared `applicantLocations` + jobsbylevel lift | do | S | none (new field) | none |
| 1 per-plugin opt-in (rdw, simplyhired) | defer | XS each | `dedupKey` once | G13 samples |
| 2 usajobs every location, US first | defer | S | low | owner sets the key |
| 2 simplyhired, prismhr, jobvite | drop (no US-filter effect) | S | — | — |
| 2 gusto-hosted | remove (already done since 2026-09-14) | 0 | — | — |
| 2 company-apple every location | defer; fixture first | S–M | low | G13 samples |
| 2 wellfound `acceptedRemoteLocationNames` | do | S | `dedupKey` once | none |
| 3 comma lists | keep gated; if tripped, narrow US-head rule only | S | low | G13 sample "USA, X" |
| 4 no-country boards | drop stamp; no tag change; defer extraction | S each | low | Assay per-site ingest count |

### Verified vs inferred

- **Verified:**
  - every file and line cited at `d1ce9ee8c`;
  - Google's documented semantics and shapes;
  - that USAJOBS `CountryCode` is a full name;
  - fixture counts (items 1 and 2) and the 6,017-value scan (item 3);
  - today's `parseLocationList` output for every quoted label;
  - Assay's keep and drop rule and its categories;
  - gusto-hosted's existing mapping (blame).
- **Inferred:**
  - how often Apple or USAJOBS list a non-US site first;
  - whether the RSS feeds carry location fields;
  - the audiences, taken from the 2026-12-08 board reports;
  - Google's page update date (not visible in the fetch).

---

## 5. Three deferred Trommel items: do or drop

Researched 2026-12-08, read-only, at `develop` d1ce9ee8c (Trommel) and the current Assay tree. Unless marked *inferred*, every claim below was checked against the code.

| # | Item | Recommendation | Size | Risk |
|---|------|----------------|------|------|
| 1 | Request-level `markets` field and region aliases (plan 10 M2, Phase L:103) | **Drop.** Remove the Phase L line and name it a non-goal, giving the reason | none | none |
| 2 | ATS "On Site" (plan 9 E10, Phase L:95) | **Build now.** It needs no measurement. One spec covers five adapters, with merge rules | S: about 1 day | Low, with the rules below |
| 3 | Shared detail loop (plan 9 E4, Phase L:97) | **Schedule a narrow extraction** for the three identical HTML loops (Dice, Wellfound, Simplify). JobsByLevel stays out. Replace the "fifth phase" trigger | S to M: about 1 day | Low. The existing specs cover it |

---

### 1. Request-level `markets` (narrowing only) and region aliases

#### What exists today
- `EVER_JOBS_MARKETS` applies to the whole deployment. Discovery drops boards tagged with countries outside the markets. For boards that search the request's country, `jobs.service.ts:824-845` runs `searchesOutsideMarkets(site, searchCountry, markets)` (`packages/plugin/src/config/source-markets.ts:197-207`) on each request. That function only judges `request-country` boards. A `countries` board is never checked per request, because discovery has already removed it.
- The markets join the cache key (`apps/api/src/jobs/jobs.controller.ts:787-788`; GraphQL `jobs.resolver.ts:138` passes `markets`). `cache.service.ts:45-53` hashes the whole parameter object.

#### Client need
- **Assay (the only client) has no need.** The sync always sends `country: "USA"` (`assay/packages/triggers/src/ingest/config.ts:258-263`, with the comment "Kept only as the Indeed-style country hint"). Its country scope is `JOBS_SYNC_COUNTRIES`, a per-job filter applied after the fetch (`config.ts:76-78,152-192`). The request schema has `country` and `siteCategories` and no market concept (`assay/packages/jobs-api/src/types.ts:71-83`). Assay is one deployment per market, and that matches `EVER_JOBS_MARKETS`, which applies per deployment.
- **The MCP server has no need today.** `buildSearchRequestBody` (`apps/mcp/src/tools.ts:1097-1125`) does not send `country` at all. Its `JobSearchParams` (`tools.ts:178-204`) has no country parameter, only free-text `location`/`locations`. An LLM caller asking for "jobs in Germany" passes `location: "Germany"`. A `markets` field would help that caller only if the MCP first exposed `country`, and only on a deployment with several markets. *Inferred:* the location text already narrows results on most boards, and a single-market deployment gains nothing from narrowing further.
- Region aliases (`EU`, …) only matter to an operator who writes a long ISO2 list in one setting. M1 already rejects regions as the primary form. No deployment has asked for them.

#### Cost if built
- A DTO field with `@IsArray @IsIn(ISO2)`, mirrored in the GraphQL input type and the MCP schema (the MCP cannot import `@ever-jobs/models` and keeps copies pinned by tests, as `MCP_CRAWL_ENUMS` does at `tools.ts:212-220`).
- The per-request check must cover **`countries` boards too**. Today only discovery filters them, so narrowing needs a second check path in `jobs.service.ts` for the board kind that discovery handles. The `not_registered`/`outside EVER_JOBS_MARKETS` diagnostics need a new detail string, and `NAMED_UNREGISTERED_DETAILS` grows.
- The field joins the cache key without extra work, because the key hashes the whole request. It still splits the cache by each distinct list.
- Docs: `API_CHANGELOG.md`, OpenAPI, and the GraphQL schema snapshot.
- Estimate: about 1 to 1.5 days with tests, with no consumer.

#### Recommendation
Drop it. In plan 10 Phase L, replace line 103 with a closed note: "Dropped 2026-12-08: Assay is one deployment per market and sends a fixed country; the MCP sends no country. Reopen through a question in `docs/questions.md` when a client serves several markets from one deployment." Dropping it reverses nothing, and the M2 rationale already holds the design.

---

### 2. E10: ATS "On Site"

#### Current code per adapter (verified)

| Adapter | Field | On-site value(s) seen in repo | Current mapping | Evidence |
|---|---|---|---|---|
| Ashby | `job.workplaceType` (string) | `OnSite` | `workFromHomeTypeFromWorkplace`: hybrid→Hybrid, remote→Remote, default null ("OnSite → none") | `ashby.service.ts:247-256,303-315`; test sets `OnSite` at `ashby.service.spec.ts:557` |
| Lever | `job.workplaceType` | `onsite` | same switch, no onsite case | `lever.service.ts:212-222,331-342`; `lever.e2e-spec.ts:73` |
| Rippling | `locations[].workplaceType` | `ON_SITE` (named in the doc comment); tests show `HYBRID`, `REMOTE` | sets of HYBRID/REMOTE → label; ON_SITE → null | `rippling.service.ts:592-606`; spec `:456,776,788` |
| Workday | `remoteType` (free text, set by the company) | `Field/Customer Site` (the only non-remote value in tests) | contains hybrid→Hybrid, contains remote→Remote, else null | `workday.service.ts:734-745,857-868`; spec `:233,513,551,558` |
| iSolved | `workplaceType` | `Onsite` | sets **only `isRemote`**, never `workFromHomeType` | `isolved.service.ts:240,319-330`; regex `isolved.constants.ts:110`; spec `:42,159,172,185` |

**Recorded fixtures:** none of the recorded JSON fixtures carry the field. `ashby-jobs.json` has 0 `workplaceType` keys, and the four Workday `moderna-*.json` files have 0 `remoteType` keys. Lever, Rippling and iSolved have no JSON fixtures. Every value comes from hand-written test cases. Counts across the five adapters' `__tests__`: `Onsite` 2 (iSolved), `onsite` 1 (Lever), `OnSite` 1 (Ashby, assignment), `Field/Customer Site` 1 (Workday), `REMOTE` 2, `HYBRID` 1, `Remote` 1, `remote` 1, `hybrid` 1, `Work from home flexibility` 1, plus Workday's `Fully Remote`, `Remote Eligible` and `Hybrid`. `ON_SITE` appears only in Rippling's doc comment. No test has a Rippling ON_SITE case. *Inferred:* the value names come from the providers' public APIs (Ashby `OnSite|Remote|Hybrid`; Lever `onsite|remote|hybrid|unspecified`; Rippling `ON_SITE|REMOTE|HYBRID`). Lever's `unspecified` is not in the repo.

**Reach:** company boards delegate through `registry.getScraper(Site.X)`. Counting `getScraper(Site.…)` in `source-company-*/src/*.service.ts` gives 220 for Ashby, 181 for Lever, 55 for Workday, 26 for Greenhouse, 0 for Rippling and 0 for iSolved. So the change reaches the 3 ATS sources, 2 more (Rippling, iSolved) and **456 company boards**. Twenty-three other non-test source files already emit `'On Site'` (for example `source-builtin`, `source-4dayweek`, Trossen Robotics), so the value is already live on the contract.

#### Contract with Assay
- `workFromHomeType` is a free `string | null` (`packages/models/src/dtos/job-post.dto.ts:108`). Assay reads it as an optional string (`assay/packages/jobs-api/src/types.ts:115,206`). The contract does not change.
- Assay maps `"on site"`, `"onsite"` and `"on-site"` to `onsite` (`assay/packages/triggers/src/work-mode.ts:57-65`). **That rule runs first** (`RULES[0]`, `:67-69`), before `isRemote === true` and before Assay's own title, location and description rules. So a Trommel `On Site` overrides every text inference Assay would make. The safety rules below come from this precedence.

#### Can it be built now without the measurement?
Yes. The measurement (the share of unknown work mode) would only have sized the benefit. It cannot show whether mapping an explicit `OnSite` is correct, and the source's own label decides that. The real risk lies in the merge and precedence rules:

1. **Merge bug if done naively.** Ashby, Lever and Greenhouse merge text and structured values with `mergeWorkFromHomeType` (`ashby.service.ts:317-324`, `lever.service.ts:344-351`). When the two differ, it returns `'Hybrid or Remote'`. Structured `On Site` plus location text "Remote" would then become `Hybrid or Remote`, which is wrong both ways. Rule: **`On Site` only when the structured value is explicit on-site and the location text adds no remote or hybrid signal** (`parsedLocations.workFromHomeType == null && !remoteMentioned`). Otherwise keep today's result.
2. **Never send `On Site` with `isRemote: true`.** Assay's `On Site` rule outranks `isRemote`. Ashby's `isRemote` can come from `parsedLocations.remoteMentioned` (`ashby.service.ts:247-250`), and iSolved's from the title text (`isolved.service.ts:322-330`). Add an assertion-style test per adapter.
3. **Rippling has a type per location.** Map to On Site only when every location that carries a type is `ON_SITE`. Mixed ON_SITE and REMOTE keeps today's `Remote`, and mixed ON_SITE and HYBRID keeps `Hybrid`.
4. **Workday's value is free text.** Match only explicit on-site wording (`/^\s*(on[\s-]?site|in[\s-]?office|office[\s-]based)\b/i`, *inferred* list). Leave `Field/Customer Site` unmapped: it is not remote, but a field role is not office on-site either, and the existing test `:556-560` pins it to null, so it keeps passing. Do the hybrid and remote checks first, as today.
5. **iSolved** gains a `workFromHomeType` only for an exact `onsite`/`on-site`/`on site` and only when `isRemote` is false. Leave its Remote and Hybrid mapping alone (it has none today). Keep this out of scope so the change stays small.
6. **Missing values or Lever's `unspecified`** produce null. That is E10's own rule.
7. Cached search results keep their old values until the TTL expires. That needs no flush, because nothing breaks: `unknown` was the previous value.

**Size:** one spec. About 5 to 15 lines per adapter plus 3 to 4 tests each: on-site explicit, on-site with remote text (stays non-On Site), missing value, and for Rippling mixed per-location values. About a day with the docs (`API_CHANGELOG.md` notes that `On Site` now comes from five ATS sources; findings register; Q-150 note). **Risk:** low with rules 1 to 3. Without them, the merge bug would mislabel exactly the jobs that matter (remote jobs at on-site-default companies).

#### Recommendation
Schedule it now as a spec with the seven rules above. Remove the measurement gate from E10's text and record that the owner no longer holds plans on measurements.

---

### 3. Shared detail loop in `@ever-jobs/common`

#### Count
Four detail phases. They are the only users of `detailTimeBudgetMs` outside common and the API: `source-dice/src/dice.detail.ts`, `source-wellfound/src/wellfound.detail.ts`, `source-simplifyjobs/src/simplifyjobs.detail.ts` and `source-jobsbylevel/src/jobsbylevel.service.ts`. Their `details:` log lines are at `dice.detail.ts:223`, `wellfound.detail.ts:195`, `simplifyjobs.detail.ts:230` and `jobsbylevel.service.ts:775,786`. No fifth phase exists.

#### Comparison
- **Dice, Wellfound and Simplify are the same loop with names changed.** File sizes are 229, 201 and 236 lines (666 in total). After the plugin name is normalised, `diff` shows 76 changed lines between Dice and Wellfound and 161 between Dice and Simplify. Most of those come from each plugin's own parse and challenge detection, its `applyDetail` and its types. The enrichment function itself (about 70 lines each: a cache pass, then budget, `detailTimeBudgetMs`, `budgetSignal`, the `stopped()` loop, challenge → `blocked` and break, no JSON-LD → `unknown` and continue, refusal → break, 404/410 → continue, the log line, the summary diagnostic) is identical apart from:
  - the order: Dice and Wellfound use `newestFirst`, while Simplify keeps feed order (`simplifyjobs.detail.ts:~195`, "already newest first");
  - `fetchAllowed` (Wellfound and Simplify only);
  - the `jobUrl` vs `url` target field and `applyDetail`'s signature (Dice's `sendExpiresAt`).
  - `newestFirst` and `statusOf` are copied verbatim in Dice and Wellfound (`dice.detail.ts:130-148`, `wellfound.detail.ts:102-120`).
- **JobsByLevel differs** (`jobsbylevel.service.ts:~700-790`): a `DetailWindow` object, `readDetail` returning `detail|'skip'|'stop'`, a daily fair-use mark, a closed window that skips instead of stopping (a507a88a6), an MCP transport, and output capped at 300 characters. E4's reason for leaving it out still holds.

#### History: fixed in one, then copied to the others
- The "stop at the first refused job page; a page without JSON-LD is not blocked" fix was made twice in separate commits, `763e2f0ed` (Dice) and `0319a8514` (Wellfound), and Simplify then inherited it by copying.
- `0263b5cca` ("end a detail fetch when the time budget ends") touched only `dice.detail.ts`. Wellfound and Simplify got the same `budgetSignal` lines by copying when they were written.
- `e22d52976` (Spec 10024, deadline) had to edit all four files by the same 7 lines each.
- Today the three copies agree. No bug fixed in one copy is missing from another (checked by the diff above).

#### Judgment
The "fifth detail phase" trigger measures the wrong thing. The cost has already been paid three times: every policy change to the loop (refusal, budget signal, deadline) has meant three identical edits and three test updates, five rounds in a single week. Extracting the three HTML loops now pays for itself on the next such change, and a fifth phase would plug into the helper.

**Design:** `runDetailPhase<T, D>()` in `packages/common/src/http/crawl/detail-phase.ts`, beside `detailTimeBudgetMs`. It takes `{ label, targets, cache: { get, set }, urlOf, parse(html): D|null, looksLikeChallenge(html), apply(job, D), budget, maxTimeMs, order?: 'newest-first'|'as-given', runtime: { now, budgetSignal } }` and returns `ScrapeDiagnostics | undefined`. It also moves `newestFirst` and `statusOf` there. Each plugin keeps its parser, challenge detection, cache, budget env var and its existing `*DetailRuntime` test hooks, passed in. JobsByLevel is a non-goal. Add a common unit spec for the loop. The three plugin specs must pass unchanged, and they are the check that behaviour has not changed.

**Size:** S to M. About 150 lines removed from the plugins and about 90 added to common, plus a common spec of about 120 lines. **Risk:** low. It refactors code that has tests, and the log line format must stay byte-identical, because Phase O's 24-hour check greps `Dice details:` and the others (plan 9 line 89). The change touches `@ever-jobs/common`, so CI runs the wide plugin suites (AGENTS §7).

#### Recommendation
Schedule it as a small refactor spec, with JobsByLevel explicitly out of scope. Replace the Phase L trigger with this spec. If the owner would rather not touch common for a refactor alone, the alternative is to drop the trigger and keep the copies, with a deviations or conventions note saying "a change to one detail loop is made in all three". The recommendation is extraction.

---

## 6. Keyed sources for a US-only Trommel 0.9.0 (research, 2026-12-08)

Read-only on the repo. No keyed API was called. Docs fetched 2026-12-08. "Verified" = read in code or in the provider's current docs; "inferred" = my judgement, not confirmed.

### 1. What home-cluster must set

| Source | Env vars (exact) | Read at |
| --- | --- | --- |
| Jooble | `JOOBLE_API_KEY` | `packages/plugins/source-jooble/src/jooble.service.ts:65` (constructor), used at `:76` |
| Adzuna | `ADZUNA_APP_ID` **and** `ADZUNA_APP_KEY` (both required) | `packages/plugins/source-adzuna/src/adzuna.service.ts:63-64`, checked at `:84` |

Both are read once in the constructor, so the pod must restart to pick them up. Both are listed in `washplant/trommel.env.example:212-218` and `trommel/.env.example:346-354`.

**The boot check does not validate them.** `apps/api/src/config/env-check.ts` checks only `API_KEYS`, auth flags and the header name. A blank, wrong or quoted key boots fine. Look for the first-search result instead (see §4).

A per-request override exists (`auth.jooble.apiKey`, `auth.adzuna.{appId,appKey}`). Assay does not need it.

### 2. Jooble

#### Missing or invalid key
- Missing: a constructor WARN, then a WARN `Skipping Jooble search — API key not configured` on every search, and `new JobResponseDto([])` with **no diagnostics** (`jooble.service.ts:78-81`). A missing key looks like an empty board. This breaks the rule in `.claude/rules/plugins.md` (Results and errors). Adzuna does this correctly with `bad_input`.
- Invalid: Jooble answers 403 ("Invalid or missing API key", per the docs). The `catch` at `:151-155` returns `classifyScrapeError(err)`, so it shows as a failed source. Good.

#### Against the current docs
Jooble REST API documentation (help.jooble.org, modified 11 Nov 2026):
- Endpoint `POST https://jooble.org/api/{key}` with a JSON body. **Matches** (`jooble.constants.ts:1`, `jooble.service.ts:88,120`).
- Request fields: `keywords`, `location` (both marked *required*), `radius`, `salary`, `page`, `ResultOnPage`, `SearchMode`, `companysearch`. The plugin sends `page`, `ResultOnPage`, and `keywords`/`location` only when set (`:108-118`). Matches, except that a search with no term or no location sends a body the docs call invalid (rare from Assay).
- Response: `totalCount`, `jobs[]` with `id` (**integer**), `title`, `location`, `snippet`, `salary` (string), `source`, `type`, `link`, `company`, `updated`. Every field matches `jooble.types.ts`. `id` is typed `string` but is a number, which is harmless here because it is only interpolated (`jooble-${raw.id}`). Inferred risk: if Jooble ids exceed 2^53, which I recall from past samples, `JSON.parse` loses precision, so ids are not exact. They are still stable enough for dedup. Low impact.
- **Country is fixed by the key, not by the request.** "Each Jooble domain (country) requires its own unique REST API key... a key generated on jooble.org provides access exclusively to US job listings." So: if the owner registered on `jooble.org`, this is a US-only feed, which fits `EVER_JOBS_MARKETS=US`. If the key came from another country domain (uk.jooble.org…), the plugin still POSTs to `jooble.org` and will 403 or return the wrong country. **Check which domain the key came from.** The `SOURCE_MARKETS` tag is `GLOBAL` (`packages/plugin/src/config/source-markets.ts:157`). It could be `countries('US')`, but it does no harm under `US`.
- **Quota: 100 requests per day per key on the free plan, reset at midnight UTC; 429 = daily limit exceeded.** The plugin pages 20 per request (`JOOBLE_DEFAULT_PAGE_SIZE`), so a search costs ceil(resultsWanted/20) requests. Assay's sync with a large `resultsWanted` and several search terms can use up 100 a day fast. Once it is used up, every Jooble call gets 429, `HttpClient` retries twice (≥5 s, then 10 s back-off; `docs/CRAWL_POLICY.md:102`), and then the call fails as `rate_limited`/`blocked`. That costs about 15 s of wasted latency per search until midnight UTC. A higher limit can be requested from Jooble support.
- Descriptions: **`snippet` only (truncated).** `link` is a Jooble `jdp` redirect page, not the employer's URL. Salary is free text; the plugin's regex parser handles `$80,000 - $120,000`-style strings and defaults the interval to yearly (`:227-287`).
- Terms: I could not read `jooble.org/api/about` (403 to automated fetch). The Jooble API is a publisher/partner programme meant to drive traffic to Jooble's `link`. Using `link` as `jobUrl` keeps that. No attribution requirement was found in the help article (unverified).

#### Crawl policy
No `crawl` in `@SourcePlugin` (`jooble.service.ts:54-58`). Defaults apply: 4 in flight, 100 ms between starts, 2 retries including 429. The daily quota is the binding constraint, not the per-second rate. Optional hardening: a `crawl` manifest with `retryStatuses` that drops 429 (a daily-quota 429 never recovers by retry), or `retries: 0` for `jooble.org`. The same can be done at runtime with no code change through `EVER_JOBS_CRAWL_POLICIES='{"sites":{"jooble":{"retryStatuses":[502,503,504]}}}'`. Check the exact keys against `docs/CRAWL_POLICY.md` §13 before using it.

#### Tests
**`source-jooble` has no `__tests__` at all.** It is baselined in `scripts/__tests__/fixtures/plugin-rules-baseline.json:268`. No unit coverage for the request body, the mapping or the salary parsing.

### 3. Adzuna

#### Missing or invalid key
- Missing either var: a constructor WARN, a WARN per search, and `JobResponseDto([], ScrapeDiagnostics('bad_input', 'Adzuna credentials not configured'))` (`adzuna.service.ts:84-90`). Correct.
- Per-request credentials are used only as a pair, never mixed with the server's (`:79-82`).
- Invalid: an HTTP 401/403 goes to `classifyScrapeError` (`:186-190`). Covered by a unit test.
- Keys travel in the query string. They are registered for raw-capture scrubbing (`:95-99`), and `raw-capture.ts:466` lists `ADZUNA_APP_ID` among the server env names it scrubs.

#### Against the current docs
developer.adzuna.com (overview, search, ToS, © 2026):
- `GET https://api.adzuna.com/v1/api/jobs/{country}/search/{page}?app_id=&app_key=`. **Matches** (`adzuna.constants.ts:3`, `adzuna.service.ts:129-136`). JSON is chosen by the `Accept: application/json` header (`ADZUNA_HEADERS`), which the docs accept; `content-type=application/json` is optional.
- Params used: `results_per_page` (capped at 50), `what`, `where`, `sort_by=date`, `max_days_old`. All are documented Adzuna params (the full list is in activedocs). Pagination is a page number in the path, and the loop stops on a short page (`:183`). OK.
- Response: `results[]` with `id`, `title`, `description`, `redirect_url`, `created`, `company.display_name`, `location.{display_name,area}`, `salary_min/max`, `salary_is_predicted`, `contract_type`, `contract_time`, `category`, `latitude/longitude`. Matches `adzuna.types.ts`. `count` and `mean` are top-level.
- **`salary_is_predicted`**: the docs sample shows a bare `0`, but the plugin compares to the string `'1'` (`adzuna.service.ts:234`). If the live API sends a number `1`, predicted (estimated) salaries will be stored as real. From memory, live responses send the string `"1"`/`"0"`, so this is probably fine; inferred, not verified. A cheap guard: `String(raw.salary_is_predicted) !== '1'`.
- Descriptions: "we currently only provide a snippet of the job description." **Truncated** (about 500 characters). `redirect_url` is an Adzuna landing/redirect URL (`adzuna.com/jobs/land/ad/...`) with tracking. That is the URL Adzuna expects publishers to send users to.
- Country: `Country.USA → 'us'` (`adzuna.constants.ts:30`), and the fallback is `us` (`:46`). The `SOURCE_MARKETS` entry is `request-country` with `servedOrUs(ADZUNA_SERVED_COUNTRIES)` (`source-markets.ts:31-32,127`), and a drift test pins the two tables together. So under `EVER_JOBS_MARKETS=US`, Adzuna runs for `USA` and for any country it does not serve (all fall back to `us`), and is left out for UK, DE and the rest. **Confirmed: US maps to `us`.** Adzuna now also serves be, ch, es, it, mx, nl, sg, which the table lacks; that does not matter for US.
- Rate limits: the plugin's constants say 25/min and 250/day (`adzuna.constants.ts:20-23`). The current docs no longer publish numbers: "The plans available to you, and their limits, are shown in your account." **Check the owner's account page.** The `requestCount` field is a per-instance counter that never resets (`adzuna.service.ts:60,121-127`). After the 25th request since boot it WARNs on every request: log noise only, no throttling.
- **Terms (important):** the free tier "is intended for evaluating the API." Permitted uses are personal job search, publishing Adzuna listings, Jobsworth and personal or academic research. "Any use… by a commercial, government or academic organisation… is permitted subject to a 14 day trial period"; after that, any product that "generates revenue or leads" needs a licence. Publishing listings requires an "Adzuna" label (≥116×23 px) linked to adzuna.com on each displayed ad. One account per person. On termination, all Adzuna data must be removed. For a personal, non-commercial Assay this is "personal job search" and fine. If Assay ever shows these jobs to other users, the attribution rule applies, and Assay has no Adzuna badge.

#### Crawl policy
No `crawl` declared. The default limiter (4 in flight, 100 ms) is far faster than 25/min if a fan-out sends several Adzuna searches at once. One search with `resultsWanted ≤ 50` is one request. Inferred: with Assay's sync running several terms back to back, a per-minute limit is reachable. The HttpClient backs off on 429 (≥5 s, then 10 s), which is acceptable. A cleaner option is a host policy `api.adzuna.com: { maxConcurrentPerHost: 1, minIntervalMs: 2500 }` via `EVER_JOBS_CRAWL_POLICIES` (runtime, no code) or a `crawl` manifest.

#### Tests
`mise exec node@26 -- npx jest packages/plugins/source-adzuna packages/plugins/source-jooble` → **2 suites, 6 tests, all pass** (both suites are Adzuna's: `adzuna.service.spec.ts`, `adzuna.raw-capture.spec.ts`; Jooble has none). Run 2026-12-08 at HEAD `d1ce9ee8c`.

### 4. Turning them on (Jooble + Adzuna)

1. home-cluster Secret → env on the trommel-api Deployment: `JOOBLE_API_KEY`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`. No quotes or trailing comments (env-check does not catch these for source keys).
2. Restart the pod (keys are read in the constructors).
3. Check: the startup log must no longer show `JOOBLE_API_KEY is not set` / `ADZUNA_APP_ID or ADZUNA_APP_KEY not set`. Then one search per plugin: `{"siteType":["jooble"],"searchTerm":"nurse","location":"Austin, TX","resultsWanted":5}`, the same with `adzuna`, and `country` `USA` or unset. A 403 on Jooble means the key is wrong or from a non-US domain.
4. Not needed: `EVER_JOBS_MARKETS` changes or a `SOURCE_MARKETS` change.

#### Fixes worth making (none blocks turning them on)
| # | Plugin | Fix | Severity |
| --- | --- | --- | --- |
| F1 | jooble | Missing key → return `ScrapeDiagnostics('bad_input', …)` like Adzuna, not a bare empty result | rule breach; matters only if the key is unset |
| F2 | jooble | Add `__tests__/jooble.service.spec.ts` (happy path, 403 → diagnostic, salary parse) and drop it from the baseline | coverage |
| F3 | jooble | Do not retry a 429 (daily quota): `crawl` manifest or `EVER_JOBS_CRAWL_POLICIES` site override | ~15 s wasted per search after the quota is used up |
| F4 | jooble | Watch the quota: 100/day. Keep Assay's Jooble `resultsWanted` small, or ask Jooble for a raise | operational |
| F5 | adzuna | `salary_is_predicted` compare tolerant of a number (`String(x) !== '1'`) | defensive, inferred |
| F6 | adzuna | Drop or fix the never-reset `requestCount` WARN | log noise |
| F7 | adzuna | Optional host pacing for `api.adzuna.com` (1 in flight, ≥2.4 s) | stays under a 25/min plan |
| F8 | both | Logging a missing key once at startup instead of per search (already in plan 10's open item) | noise |

Inferred, not verified: neither plugin's live response shape was checked, because no keyed call was made. The shapes match the current docs.

### 5. Other keyed sources (US view)

| Source | Env vars | Cost / signup | Quota | Worth a key for US? | Plugin health risk (spot-check) |
| --- | --- | --- | --- | --- | --- |
| **usajobs** | `USAJOBS_API_KEY`, `USAJOBS_EMAIL` (both; the email is sent as User-Agent) | Free. Request a key at developer.usajobs.gov (APIRequest form: name and email; key emailed). OPM ToS. | No request-rate limit published; ≤500 rows/page, ≤10,000 rows/query; "Public" jobs only by default | **Yes.** Every US federal job, full descriptions (`Fields=Full`), salaries, no scraping | **Low.** `https://data.usajobs.gov/api/Search`, headers `Host`, `User-Agent`=email, `Authorization-Key`, params `Keyword`, `LocationName`, `ResultsPerPage`, `Page`, `DatePosted` (0–60), `Fields=Full`: all match the current GET /api/Search reference. Declares `crawl` with `userAgentMode:'plugin'`. Nit: missing key returns a bare empty result (no diagnostic). Under `EVER_JOBS_CRAWL_USER_AGENT_MODE=strict` the email UA is dropped and the API may refuse. |
| **careeronestop** | `CAREERONESTOP_API_KEY`, `CAREERONESTOP_USER_ID` | Free (US DoL). **"Currently, we are not accepting new API registrations"** (technical-information page, 2026-12-08). | n/a | **No: cannot get a key.** | **High.** The URL is `v2/jobsearch` but uses the v1 path layout (`…/{sortColumns}/{sortOrder}/{startRecord}/{pageSize}/{days}`). It maps `Title`/`Description`/`DatePosted`/`RecordCount`, while the documented v1 fields are `JobTitle`/`DescriptionSnippet`/`AcquisitionDate`/`JobCount`. So `title` falls back to `JvId`, and description and date are null. v2 docs are not public. `USER_ID` defaults to `'anonymous'` (invalid). An empty keyword or location produces `//` in the path (the API needs `0` or `US`). Also sets a browser UA header (stripped by the crawl policy). Needs a rewrite if a key is ever obtained. |
| **talroo** | `TALROO_PUBLISHER_ID`, `TALROO_PUBLISHER_PASS` | Talroo Publisher Program (talroo.com/publish): an approved publisher account, a pay-per-click feed for sites that send traffic | 429 "rate limit or feed paused due to volume"; no number published | **Probably not.** Meant for publishers who monetise clicks; hourly/frontline jobs; approval needed | **Medium-high bug.** Endpoint `api.jobs2careers.com/api/search.php` (Search API 2.1.0) is live and the params match. But `jobUrl: raw.onclick` (`talroo.service.ts:176`) stores a JavaScript `j2c_view(...)` string, not a URL. The fix is to send `link=1` and use `raw.url`. `ip: '127.0.0.1'` is required to be the end user's IP (fraud/analytics), and may get the feed paused. |
| **findwork** | `FINDWORK_API_KEY` | Free account at findwork.dev (key under /developers after login) | Not published (inferred: low) | **Marginal.** Software and remote dev jobs only, largely aggregated from boards Trommel already scrapes (HN, remote boards) | Low/unknown. `https://findwork.dev/api/jobs/` is live (401 without a token), `Authorization: Token …`, `search`/`location`/`sort_by`. Docs are behind login, so not checked. |
| **authenticjobs** | `AUTHENTICJOBS_API_KEY` | — | — | **No.** | **Dead.** The plugin uses the legacy `https://authenticjobs.com/api/?method=aj.jobs.search&format=json` API. `/api/` returns **404** on 2026-12-08 while the site is up. The API appears retired; candidate for `RETIRED_SOURCES`. |
| **exa** | `EXA_API_KEY` | Paid (pay-as-you-go; small free credit on signup). dashboard.exa.ai | per plan | **No.** It searches the web restricted to linkedin, indeed, glassdoor, greenhouse, lever, ashby… (`exa.constants.ts:9`): mostly duplicates of sources Trommel already scrapes, at a per-call cost, with LLM-ish parsing of pages | Low: uses the `exa-js` SDK (2.29.0 installed) `searchAndContents`; the service is active. |
| **upwork** | `UPWORK_CLIENT_ID`, `UPWORK_CLIENT_SECRET`, optional `UPWORK_GRANT_TYPE`, `UPWORK_ACCESS_TOKEN`, `UPWORK_REFRESH_TOKEN` | Free, but Upwork must approve an API key application (developers.upwork.com) and states a use case; OAuth2 | per app | **No** for a job-search (employment) product: freelance gigs, client country ≠ work location, approval friction | Medium: GraphQL `https://api.upwork.com/graphql` is live (401 without a token). The query shape was not checked against the current schema. |
| reed, arbeitsagentur, francetravail, jobtechdev | (non-US) | — | — | **No.** `EVER_JOBS_MARKETS=US` does not register them | n/a |

#### Recommendation for a US-only deployment
1. **Jooble + Adzuna**: set now (above). Mind Jooble's 100/day and Adzuna's evaluation-tier terms.
2. **USAJobs**: get a key. It is free, quick, reliable, full descriptions, and the plugin matches the current API.
3. Skip CareerOneStop (no new registrations, and the plugin is broken anyway), Talroo (publisher programme, and the URL bug), Exa (paid duplicates), Upwork (freelance, approval), Authentic Jobs (API gone; retire the plugin), Findwork (marginal).

### Sources
- Jooble REST API docs: https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation (modified 11 Nov 2026)
- Adzuna: https://developer.adzuna.com/overview , /docs/search , /docs/terms_of_service
- USAJobs: https://developer.usajobs.gov/api-reference/get-api-search , /guides/rate-limiting
- CareerOneStop: https://www.careeronestop.org/Developers/WebAPI/technical-information.aspx , /Developers/WebAPI/Jobs/list-jobs.aspx (v1)
- Talroo: https://www.talroo.com/publisher/developers , https://docs.talroo.com/api/search
- Unauthenticated HEAD/GET status checks (no keys): authenticjobs.com/api/ 404; findwork.dev/api/jobs/ 401; api.upwork.com/graphql 401; data.usajobs.gov/api/Search 401; api.jobs2careers.com/api/search.php 400.

---

## 7. Old open questions and small deferred fixes: research (2026-12-08)

Repo `trommel` at `d1ce9ee8c` (develop, 0.9.0 + release record). Read-only. "Verified" = read in code at HEAD or run; "inferred" = reasoned, not run.

Fork point: upstream `develop` at `6702b0bb`, 2026-12-03 (`docs/upstream-review/deviations.md` line 3). `git show 6702b0bb:docs/questions.md` already holds Q-002 to Q-129 (127 headings), so **every question numbered Q-129 or lower is upstream (pre-fork) work**. Q-126 is the only one of those the fork owner has resolved (2026-12-03). Q-130 onward are fork questions.

### Part A — open questions

#### A.1 The nine named questions (all upstream, Specs 1714/1715 and T-2674)

Each one's default already ships in code. None needs new work for the fork's production (US market, auth on, `callerOverrides` default `stricter`).

| Q | Question (one line) | State at HEAD (verified) | Recommendation |
|---|---|---|---|
| Q-120 | Keep the extra pre-1714 compatibility switches or fold them into one token list | All present: `EVER_JOBS_CRAWL_STRICTER_RULES` (`apps/api/src/config/configuration.ts:210`), `…_PROXY_PIN_SCOPE` (`packages/common/src/http/crawl/env.ts:132`), `…_ROBOTS_BACKOFF` (`env.ts:141`), `EVER_JOBS_SEARCH_STOP_ON_503` (`configuration.ts:253`), `SOFTY_LEGACY` (`packages/plugins/source-ats-softy/src/softy.config.ts:88`); documented in `.env.example:126,148,152,175,203` | **A, keep them.** Folding them is a fork change to upstream-owned files that every later port of `crawl/env.ts` would have to work around, and it gains nothing. They are off-by-default escape hatches. |
| Q-121 | Builtin host policies (Softy) beat preset and global env, so `strict` gets a 10 s Softy throttle floor, not 30 s | Precedence as described; `BUILTIN_SOFTY_HOST_POLICY` at `packages/common/src/http/crawl/defaults.ts:169-182`; operator `hosts` still win | **A, keep.** It is upstream's design, the operator layer overrides it, and the fork's production doesn't search Softy (no US market, see Q-122). B would touch the resolver in `@ever-jobs/common`, a fork deviation for a case nobody hits. |
| Q-122 | Pacing, cool-downs and caches are per process; fleet-wide shared state? | A shipped: `EVER_JOBS_CRAWL_FLEET_SIZE` (`configuration.ts:208`, `health.controller.ts:139`), default 1. No shared (Valkey) limiter exists | **A, adopt; B stays unspecced.** Only worth building if the fork runs more than one API replica behind one egress IP *and* a host's operator complains. The production replica count isn't recorded in this repo (inferred: the home cluster; `docs/DEPLOYMENT.md:72` is only an example with `replicas: 2`). |
| Q-123 | When the live Softy e2e runs in CI | A shipped: `.github/workflows/ci.yml:9-13` (weekly cron `23 4 * * 1` + dispatch), `ci.yml:326-335` gate, `packages/plugins/source-ats-softy/__tests__/softy.e2e-spec.ts:33-34` | **A, adopt** (as shipped). The fork's Q-130 (live e2e opt-in through `EVER_JOBS_LIVE_E2E`) already covers the rest. Note the weekly schedule re-runs the whole CI workflow once a week. That's harmless, but if the owner wants CI only on push, B (dispatch only) is a one-line change in `ci.yml`. |
| Q-124 | Deployment items outside the repo (contact, `From`, auth, caller proxies) in upstream's `k8s-gitops` | **Moot for the fork.** `k8s-gitops` is upstream's infrastructure. The fork's settings are rows in Spec 10005 §4.4: auth on by image default (`.specify/specs/10005*/spec.md:138`), contact set (`:142`, Q-145). Caller proxies are refused by default because `callerOverrides` defaults to `stricter` (Q-126; `env.ts:304` "default `any` only when caller overrides are `any`") | **Moot:** settled by Q-126, Q-143 E, Q-145 and Spec 10005 §4.4. |
| Q-125 | `jobUrlFetchedAt`, a new public job field, so `?liveness=true` skips pages fetched in the same request | A shipped: `packages/models/src/dtos/job-post.dto.ts:132`, `tool_manifest.json:554`, `apps/api/src/jobs/jobs.controller.ts:432`, `crawl-policy.mapping.ts:297-309`. Only Softy sets it (`source-ats-softy/src/softy.service.ts`) | **A, adopt** (as shipped). It's additive and optional, and Assay ignores it. No work. |
| Q-127 | Our deployment's `EVER_JOBS_CRAWL_FLEET_SIZE` and crawler contact | The contact half is **settled** by Q-145 (`EVER_JOBS_CRAWL_CONTACT=https://github.com/jrmatherly/Trommel/issues`, `From` unset, Q-143). The fleet size is unset (default 1) | **B, as already done** (contact only, fleet size 1). Revisit the fleet size only with Q-122. |
| Q-128 | Softy's retry and back-off numbers (1 retry on 429/503, 10 s floor, 30 s server-error cool-down) | A shipped: `defaults.ts:169-182`, `softy.constants.ts:305-322`, parity test | **A, keep.** It's upstream's agreement with Softy's operator. The fork doesn't scrape Softy for its US deployment. A change would be a deviation in two files. |
| Q-129 | MCP `get_salary_insights`: jobs with no pay period or in another currency | A shipped: `apps/mcp/src/tools.ts:1277-1322` (`yearlyPay` returns `null` with no period; `mostCommonCurrency`) | **A, adopt.** The question's example source (Naukri) was deleted in 0.9.0, so even fewer jobs lack a period now. No work. |

**Note on Softy's market:** `source-ats-softy` carries no `SOURCE_MARKETS` tag, so it counts as global (`packages/plugin/src/config/source-markets.ts` has no `SOFTY` entry). It is an ATS adapter for French tenants (inferred from its `.fr` tenants and `offres` paths), so a US deployment only reaches it through a company source or a named request. That's fine, and it's why Q-121/Q-122/Q-128 don't matter in production.

**Suggested single resolution text for all nine:** "Resolution (owner, <date>, plan 11): adopted as shipped — Q-120 A, Q-121 A, Q-122 A (shared state not planned), Q-123 A, Q-124 moot (Q-126, Q-143, Q-145, Spec 10005 §4.4), Q-125 A, Q-127 B (contact per Q-145; fleet size 1), Q-128 A, Q-129 A."

#### A.2 Other questions without a resolution

The file has **about 95** questions with no owner resolution (`_pending review._`, `_open_`, `pending`, or no Resolution line). Only **Q-157** and **Q-145** are fork questions. Q-145 is not really open: it has an inline "Options and resolution (owner, 2026-12-04)" block, and only the scan regex misses it. Everything else is upstream (pre-fork) and records a default that the code follows.

##### Fork, still open
- **Q-157**: measure plan 8 a week after 0.7.0 deployed (about 2026-12-15). This is an operational task, not a decision. It's listed in plan 9 at `docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md:91`. **Recommendation:** keep it. Its "Default: measure as above" stands, and it closes when the numbers are appended to findings F28. No code.

##### Upstream, superseded by a fork decision (mark "superseded by …")
| Q | Superseded by |
|---|---|
| Q-002 specs location | `AGENTS.md` §4 "There is no `docs/specs/` mirror. `.specify/specs/` is the only location" → **B** |
| Q-097 default UA mode | Q-143 E (Trommel UA, `docs/CRAWLER.md`) |
| Q-098 default pacing numbers | Kept as shipped. Q-147/Q-148 (Lever `Crawl-delay`, fan-out fairness) refine it. **Adopt A** |
| Q-099 boards whose robots.txt disallows us | Q-145 (robots `off` for v0.1.0), Q-150 (`respect` in deployment), Q-156 (fourdayweek) |
| Q-059 live-host e2e timeouts | Q-130 (live e2e opt-in) and Q-133 (default HTTP timeout) |

##### Upstream, moot
| Q | Why |
|---|---|
| Q-006 BullMQ vs Bull | No queue was ever built. No `bullmq`/`bull` dependency in any `package.json` (verified). Moot until a queue is specced |
| Q-007, Q-021, Q-024, Q-042 | Process questions for upstream's hourly unattended run (spec packaging, backlog pick, "backlog exhausted" policy). The fork's process is `AGENTS.md` §4/§9 and `docs/runbooks/scheduled-run.md` |
| Q-005 persistence backend | Built as defaulted: `packages/plugins/store-postgres-prisma`, `store-sqlite-drizzle`, `store-memory` all exist (verified). **A** |
| Q-004 dedup hashing | Built as defaulted (C, hybrid): `packages/plugins/dedup-hybrid` (verified). Later fork refinements: Q-151 |

##### Upstream, still live and worth doing (small)
| Q | Verified state | Recommendation / size |
|---|---|---|
| **Q-096** shared location parser mis-splits | Ran `parseLocationText` at HEAD (`packages/common/src/utils/location-parser.ts:2274`). `Sarajevo, Bosnia & Herzegovina` is **fixed** (one site, country). Still wrong: `Austin - TX` → `{city:'Austin', name:'TX'}`; `Pune - Maharashtra` → `name:'Maharashtra'`; `New York, NY 10001` → `name:'10001'`; `Remote - US` gives `text:'US'` but `United States (Remote)` gives no `text` | **Live; worth a spec.** `Austin - TX` losing its state matters to a US deployment whose client filters by state/country. Fix: in the dash-split branch, try a US state / province lookup on the second part before it becomes `name`; move a trailing 5-digit / ZIP+4 token to `postalCode`. About half a day plus fixture tests. `@ever-jobs/common` is touched, so the plugin suites go to CI. Needs a deviation row unless upstream has fixed it since (check upstream first) |
| **Q-093** Rippling ignores `searchTerm`, `location`, `isRemote`, `jobType`, `offset` | `grep searchTerm` in `packages/plugins/source-ats-rippling/src/*.service.ts` finds nothing (verified) | **Live.** Option A (client-side `applyInput`, paging until the filtered count is met), about half a day. Low priority: company-source fan-out mostly runs with Assay's keywords, and the unfiltered results are then filtered by Assay (inferred). Do it only with an upstream check first |
| **Q-008** "Ported from …" comments | Still present in 9 files, e.g. `packages/common/src/utils/experience-extractor.ts:3` and the `StapplyMap` UA at `packages/plugins/source-company-cursor/src/cursor.service.ts:30` (verified) | **C, leave.** The rule came from upstream's run brief. The fork has no such rule, and editing upstream files only adds port conflicts. One exception: the cursor plugin's `StapplyMap/1.0` UA names a third-party project on the wire, so check whether it's still sent under `userAgentMode` (Q-143 made the honest UA the default, so it's likely only sent with a plugin opt-in; inferred) |

##### Upstream, plugin-level defaults, shipped (bulk "adopt as shipped")
Q-015–Q-020, Q-022, Q-023, Q-028–Q-031, Q-041, Q-043–Q-058, Q-060–Q-088 (those without a resolution), Q-090–Q-092, Q-094, Q-095, Q-100–Q-110. Each names a default that the plugin or core code follows. I spot-checked that every plugin they name still exists (48 packages checked, none missing). I verified a few defaults in code: `EVER_JOBS_LIVENESS_MAX_URLS` defaults to 100 (`apps/api/src/config/search-config.ts:27,144`, Q-101 A); `ERR_STORE_BACKEND_DOWN` exists (`apps/api/src/config/store-config.ts`, Q-102 A+C); Q-104 order A (by site), which Assay avoids by using NDJSON (inferred). **Recommendation:** add one line to `docs/questions.md` (or a bulk note at the top of the pre-fork block): "Pre-fork questions Q-002 to Q-129 with no resolution: adopted as shipped by the fork owner on <date> (plan 11), except Q-093, Q-096 (live, specs planned) and Q-006, Q-007, Q-021, Q-024, Q-042 (moot), Q-002, Q-059, Q-097, Q-098, Q-099 (superseded)." Per-question edits aren't worth it: these are upstream history, and the fork never ports their resolution text anyway.

Q-003 (circuit breaker 5 failures / 30 s): the hand-rolled breaker is in `packages/plugin/src/circuit-breaker/circuit-breaker.service.ts`. I didn't read its numbers (**inferred** A). Adopt as shipped.

### Part B — small deferred fixes (all verified at HEAD)

| # | Finding (file:line) | Exact fix | Verdict |
|---|---|---|---|
| 1 | `scripts/wire-company-source-tail.ts:158-165` skips only when the exact line `  [Site.KEY]: GLOBAL,` exists. A hand tag (`[Site.KEY]: US,` / `countries('PT')`) gets a second `GLOBAL` key, so the file has a duplicate property (TS1117 at type check, after the script reports success) | Replace the `includes(tagLine)` test with a key test on the table body: `const table = sourceMarkets.slice(tableIdx, closeIdx); if (!new RegExp(`^\\s*\\[Site\\.${d.enumKey}\\]\\s*:`, 'm').test(table))` (compute `tableIdx`/`closeIdx` first). Add a case to `scripts/__tests__/wire-company-source-tail.spec.ts` (fixture around lines 63-70): a source table holding `[Site.SOUNDRYX]: US,` → output unchanged | **Fix now** |
| 2 | `scripts/__tests__/plugin-registration.spec.ts:313` `expect(siteOfPlugin.size).toBeGreaterThan(pluginIds.length - 10)` tolerates up to 9 unresolved plugins. Replicated the resolver at HEAD: **1,958 of 1,958 resolve** | Replace with `expect(pluginIds.filter((id) => !siteOfPlugin.has(id))).toEqual([])` (it names the offenders). Also covers a plugin with no `src/`, which `sources` drops (none today) | **Fix now** |
| 3 | `packages/plugin/src/discovery/plugin-discovery.service.ts:107-109` logs `Markets: US (N boards outside)`, counting only `countries` boards skipped at discovery (`isOutsideMarkets`, `source-markets.ts:190-194`). The `request-country` boards (indeed, glassdoor, adzuna, careerjet; `source-markets.ts:113-128`) are registered and left out per request (`searchesOutsideMarkets`, `:197-207`), so the count understates and the operator can't see them | In the register branch add `if (markets && sourceMarket(metadata.site).kind === 'request-country') perRequest++;` (`sourceMarket` is exported, `source-markets.ts:164`), then log `` `Markets: ${…} (${outsideMarkets} boards not registered, ${perRequest} checked per request)` ``. Update `docs/UPGRADE_GUIDE.md:20`, which quotes `Markets: US (33 boards outside)`. **Also fix the garbled sentence in that same paragraph:** "…`source-markets.ts`. and indeed, glassdoor, adzuna and careerjet run only…" | **Fix now** |
| 4 | `docs/upstream-review/deviations.md:90` (Spec 10022 row): says "the three services are `@deprecated`, removal target 0.9.0" and "a port that changes `source-naukri`… is SKIP until 0.9.0 deletes them" (they were deleted in 0.9.0), and has the typo "a `outside EVER_JOBS_MARKETS` detail" | Ours cell: "`RETIREMENTS` (`packages/plugin/src/config/retired-sources.ts`, Spec 10035) lists each retired source with its question and removal release (now drupaljobs, functionalworks, crunchboard, androidjobs: Q-162, 0.10.0); discovery never registers them and logs them as retired. A named site with no scraper gets a `not_registered` `perSource` row (`retired (<question>)`, `disabled by EVER_JOBS_DISABLED_SOURCES`, `outside EVER_JOBS_MARKETS` or `not registered`) on both of the fan-out's returns, outside `sourcesFailed` and `problemSources`; the generated MCP id list leaves retired ids out. naukri, joinrise and echojobs (Q-159) were deleted in 0.9.0 (Spec 10036)." Verdict cell: "…a port that changes a source in `RETIREMENTS` is SKIP until its removal release deletes it; a port that changes naukri, joinrise or echojobs is SKIP (deleted)." | **Fix now** |
| 5 | `.claude/skills/new-source-plugin/SKILL.md:8` says "1,961 plugins". At HEAD: **1,958** `packages/plugins/source-*` packages, 1,957 in `ALL_SOURCE_MODULES` (`source-tesla-playwright` is not in the barrel), 4 of them retired, so **1,953 registerable**. After the 0.10.0 deletion: 1,954 packages | Write "about 1,950 plugins". `AGENTS.md:145` and `README.md:1345` already say "about 1,960" (suites). An exact number goes stale with every add or delete | **Fix now** (word change) |
| 6 | `packages/plugin/src/config/source-markets.ts:58-59` `LANDINGJOBS: countries('PT')` "(medium confidence)". Live check, 2026-12-08: `GET https://landing.jobs/api/v1/jobs?limit=50&offset=…` (5 requests, 59 distinct jobs): by `locations[].country_code`, PT 52, DE 2, PL 1, none (remote) 6 | **Tag is right; keep PT** (88% PT; a DE/PL-only deployment loses 3 jobs). **Bigger finding, verified by that fetch:** the plugin reads fields the API no longer sends. `landingjobs.service.ts:149-152` reads `raw.city`/`raw.country_name`, and the API returns `locations: [{city, country_code}]`. Salary reads `salary_low/high` (`:155-160`), and the API sends `gross_salary_low/high`. The API also sends `url` (the canonical page), but the plugin builds `landing.jobs/jobs/{id}` (`:176`). So **every landingjobs job has no location and no salary.** Fix: map `locations[0]` (city, `country_code` through the ISO helper), `gross_salary_*`, and prefer `raw.url`; update `landingjobs.types.ts` and the fixture. About 2 h | Tag: leave. Field mapping: **fix** (its own commit, `fix(source-landingjobs)`). It doesn't affect the US production, where landingjobs is out of market, so it can wait for plan 11 |
| 7 | `source-markets.ts:64` `BAYT: countries('AE','SA','QA','KW','BH','OM','EG','MA')`, and Spec 10033's table (`.specify/specs/10033-company-and-regional-markets/spec.md:30`) says "any other request country falls back within them". But any request country outside `BAYT_COUNTRY_PATHS` searches `/en/international/` (`packages/plugins/source-bayt/src/bayt.parse.ts:111-135`, `bayt.constants.ts:26`), and the plugin itself expects jobs there from Jordan, Lebanon, Algeria, Tunisia, Iraq, Palestine, Libya, Sudan, Syria, Yemen (`BAYT_EXTRA_COUNTRIES`, `bayt.constants.ts:51-62`). Live check of the international page: **403** (bot wall), so I couldn't count | Add `'JO','LB','DZ','TN','IQ','PS','LY','SD','SY','YE'` to the bayt tag, with a comment "plus the countries `/en/international/` lists (`BAYT_EXTRA_COUNTRIES`)". Correct the Spec 10033 table row. A US deployment is unaffected (still outside). A JO/LB deployment would no longer drop bayt | **Fix now** (one line plus spec row); low impact |
| 8 | `packages/plugins/source-dice/src/dice.detail.ts:100-107` `diceSendExpiresAt()` runs on every scrape (`:162`) and warns each time for a bad value. `diceDetailBudget()` (`:85-98`) has the same per-call warning for `DICE_MAX_DETAIL_FETCHES` | No plugin has a boot hook (no `onModuleInit` in any `source-*` plugin, verified), and reading at construction would break the per-call `env` tests. Use the Softy pattern instead (`softy.config.ts:29-36`, `warnOnceMessage`): a module-level `Set<string>` keyed `NAME=value`, so each bad value warns once per process. Apply it to both Dice warnings. A test calls each function twice with a bad value and expects one `warn` | **Fix now** |
| 9 | `README.md:962-965` labels `experienceRange`, `companyRating`, `companyReviewsCount`, `vacancyCount` "(Naukri, retired in 0.8.0)". Naukri was deleted in 0.9.0 (`README.md:1144`), and these fields are **still set** by other plugins (verified): `experienceRange` by wttj, wellfound, workatastartup, internshala, bdjobs; `companyRating` by glassdoor (`glassdoor.service.ts:321`); `vacancyCount` by bdjobs (`bdjobs.parse.ts:550,620`); `companyReviewsCount` by **none** | `experienceRange (WTTJ, Wellfound, Work at a Startup, Internshala, bdjobs)`; `companyRating (Glassdoor)`; `companyReviewsCount (no current source)`; `vacancyCount (bdjobs)` | **Fix now** |
| 10 | `apps/cli/src/cli.module.ts:108,141,167,172` (imports) and `:311,344,370,375` (module list) still name the four retired boards | Harmless at runtime: the CLI imports `PluginModule` (`cli.module.ts:178,190`), whose discovery skips retired sites (`plugin-discovery.service.ts:67-73`). The imports must go in the same commit that deletes the four packages in 0.10.0, or the CLI build breaks | **Leave**, and add it to the 0.10.0 deletion spec's task list (as Spec 10036 did for naukri and the other two) |

#### Commit grouping
1. `fix(scripts): wiring tail and registration check are exact` — items 1, 2 (scripts and their tests only; `npm run test:scripts`).
2. `fix: market log counts per-request boards, bayt tag, Dice warns once, doc corrections` — items 3, 7, 8 (code plus tests: `packages/plugin` suite, `source-dice` suite, `test:core`) and the doc items 3 (UPGRADE_GUIDE), 4, 5, 9 (`npm run lint:docs`). If the owner prefers code and docs apart: split off `docs: …` for 4, 5, 9.
3. (Optional, plan 11) `fix(source-landingjobs): read locations, gross salary and url` — item 6's defect.

Every Trommel fix that starts here gets a deviations row only if it's a standing difference from upstream (items 1–3, 7, 8 touch fork-only files or fork-added code: `wire-company-source-tail.ts`, the market tagging, and the Spec 10029 Dice setting are fork work, so no new row is needed; the landingjobs field fix would be a fork fix in an upstream plugin and needs a row unless upstream fixed it).

---

## 8. Dice duplicates in Assay (added 2026-12-08, evening)

Assay asked whether 0.9.0 changed Dice's external id: 8 of the 10 new duplicate groups after 0.9.0's first sync were Dice rows under a new `dice-<32 hex>` id, with the same company, title and location. **It did not.** The id is Dice's own posting id (`dice.service.ts:93`, unchanged since `6717b7677`), and 0.9.0 touched only Dice's detail and `expiresAt` code.

### Production measurement
Home-cluster ran two queries, read-only on Assay's standby, at 19:39 UTC; the queries are in Assay's research note below.
- **Query (a), same-site groups** (site, company, title and location equal):

  | Site | Groups | Extra rows | Share of the site's rows |
  | --- | --- | --- | --- |
  | dice | 280 | 362 | 10.6% |
  | builtin | 242 | 394 | 10.3% |
  | mycareersfuture | 906 | 2,408 | 37% |
  | canadajobbank | 161 | 400 | 49% |
  | simplifyjobs | 84 | 124 | 12.6% |

  - builtin is a one-time leftover: its ids changed to `builtin-<n>` in 0.7.0.
  - mycareersfuture, canadajobbank, internshala and solidjobs are outside `EVER_JOBS_MARKETS=US` since 0.9.0.
- **Query (b), 20 Dice groups:**
  - every row has its own guid, so they are different Dice pages, not one page whose id changed;
  - each group shares one `dedupKey`;
  - in 5 groups the description is identical, with copies 13.5 to 40 h apart (one group: 12-05 07:01, 12-06 23:32, 12-08 16:01);
  - groups 15 to 20 predate 0.9.0.

### What Dice's API offers
Measured on 209 jobs: 9 from the fixtures and 200 from two live searches with the Trommel User-Agent.
- `jobId` equals `id` on every job, and `guid` maps one to one to `id`.
- There is no requisition or reference field (`positionId`, `jobReferenceId`, `externalId`, `requisitionId` and others came back on no job).
- The extra fields are `recruiterId` (40% of jobs), `clientBrandId` (the posting account) and `employerType`.
- An edit keeps the id (inferred): `modifiedDate` advanced under the same id on 143 of 200 jobs, and `validThrough` = `modifiedDate` + 31 days on the 3 fixture pages.
- A repost or an ATS re-send gets a new `id`, `guid` and `postedDate`.

### Live sample (200 jobs)
There were 7 groups with the same company, title and location.
- **6 were different roles:** summary similarity 0.02 to 0.36, different pay, or different `Job#` numbers (Apex 3060883 and 3060770).
- **1 was exact copies:** Genesis10 posted the same job 6 times within 35 s, with the same summary, salary, type and account.
- **So a company + title + location rule would wrongly merge real sibling roles** (Assay's D23, Trommel's Q-151). Only an exact content match is safe.

### Assay side (read in Assay's code)
- `external_id` is unique, and the `dedupKey` lives in `raw_data`.
- A new id is a copy only of another site's row with the same key (`ingestor.ts:28-29,234-245,816`). D23 accepts "a source that lists one posting under two ids gets two rows" (Assay `docs/specs/01a-full-and-keyword-sync/spec.md:397-423`).
- Both copies show in Best for me (`best-for-me.ts:61-91`) and in search, and each one spends its own evaluation.
- An unseen row gets a badge after 14 days and is cleaned up after 90 (`freshness.ts:31`, `cleanup.ts:164-168`).

### Options and the owner's choice
The owner chose (2026-12-08): **fold identical copies within one Dice scrape into one job (`vacancyCount` = n), and send a `postingFingerprint`** (a hash of `clientBrandId`, normalised title, location, employment type, salary text and the search summary, all from the search API), so Assay can replace an older same-site row with an equal fingerprint. **Condition: Assay agrees first.** A proposal went to Assay's coordinator session at ~21:00 UTC.

Assay agreed the same day, from its own code (read-only); its side still needs its own plan and the owner's approval:
- **a) Format:** an optional string, sent as `v1:<sha256 hex>` and never compared across versions. Same site and equal value means the same posting. Absent, not empty, when not computed. The DTO docs list the exact fields and normalisation.
- **b) Takeover:** the oldest row is kept and the newest content carried forward. `jobs.external_id` is unique (Assay `packages/db/src/schema/jobs.ts:45`), and applications, evaluations and `user_jobs` cascade on `jobs.id`, so both stay; the new Dice id goes into `raw_data.id`. It takes over at once, with no 14-day wait.
- **c) Scope:** Dice only. Before Trommel sends the field for another board, it tells Assay, with that board's measured false-match check.
- **d) Copies:** `vacancyCount` goes into `raw_data`, unused for now. Dropping copy ids is fine if the kept id is deterministic across scrapes (earliest `postedDate`, then smallest id); one that alternates costs Assay a write every sync.

Plan 11 records this as decision F1 and 0.10.0 Phase 7 (Spec 10043).

Rejected:
- switching the id to `jobId` (it equals `id`) or to `guid` (no gain, and every stored row's id would change once);
- a company + title + location merge (it merges real sibling roles);
- doing nothing.

### Raw research
The research notes and the live samples are in a session scratch folder and are not kept. This section carries their findings.
