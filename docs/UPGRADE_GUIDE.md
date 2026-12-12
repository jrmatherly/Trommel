# Upgrade Guide

## 0.14.0 (2026-12-11) — Greenhouse company plugins delegate, search metrics, MCP and API fixes (Specs 10061 to 10067)

**Greenhouse company plugins delegate to the shared Greenhouse plugin (Spec 10067).** No configuration change. 806 `source-company-*` plugins that called Greenhouse themselves now go through `greenhouse`, like 26 already did. Job `id`, `site` and `jobUrl` stay the same. What changes for their jobs: `datePosted` is a date and the first publication date; `companyName` is always the plugin's name; descriptions are entity-decoded and keep paragraphs, and `descriptionFormat: html` returns HTML; every job carries `atsId` and `atsType: 'greenhouse'`, which counts as ATS-sourced in legitimacy scoring; some jobs gain `workFromHomeType`, `offices` or compensation. Dropped: these plugins no longer filter by `searchTerm` or `location` themselves (no delegating plugin does), the per-plugin `jobUrl` fallbacks (the shared plugin's `boards.greenhouse.io` link applies when a job has no `absolute_url`), the 30 s timeout (60 s), and the default of 50 results (100). With `GREENHOUSE_API_KEY` and `GREENHOUSE_HARVEST_BOARD` naming one of these boards, that plugin now reads the Harvest API, as the other delegates do. The shared plugin also trims `title` and `department`. Greenhouse board requests now go to `boards-api.greenhouse.io`, the host Greenhouse's Job Board API docs name, instead of `api.greenhouse.io`; a firewall or proxy allow-list, or an operator crawl-policy entry, that names the old host needs the new one, and keeps the old one for `stratolaunch`, which does not delegate and still calls `api.greenhouse.io`. A client that stores `dedupKey` sees it change once for jobs whose `companyName`, location or `isRemote` changed (56 of the 2,265 fixture jobs had a board `company_name` other than the plugin's name).

**SimplyHired marks fewer jobs remote; USAJobs sends a job type (Spec 10066).** No configuration change. A SimplyHired job is remote only when its search card's location says "remote" or its page's JSON-LD says `TELECOMMUTE`; before, any "remote" in the page text ("remote control") made it remote. A card location such as "Austin, TX" now arrives as `city` `Austin` and `state` `TX` instead of the whole label in `city` ("Remote in Austin, TX" too), and a card that says only "Remote" no longer sends `city: 'Remote'` (`EVER_JOBS_LOCATION_REMOTE_CITY=true` keeps it); both apply only when the job page gives no location. A client that stores `dedupKey` sees it change once for SimplyHired jobs whose location or `isRemote` changed. USAJobs sets `jobType` to full-time or part-time from the posting's schedule, and `null` for shift work, intermittent, job sharing and multiple schedules.

**MCP search tools need a query (Spec 10065).** `search_jobs`, `search_remote_jobs` and `get_salary_insights` called with no `query`, or a blank one, return a tool error and send no request; before, they crawled every default source. `search_jobs` that names a `source` or `company` still lists that board's jobs without a query. Their response adds `sources` (`by_reason` counts and up to 20 `problems` rows), and `remote_only` now also sends `isRemote: true` to the API, so fewer on-site jobs crowd out the `limit`. No configuration change.

**One cache miss per search after the deploy (Spec 10064).** Cache keys now carry the API version, so a release never serves the previous version's output from cache. The first search of each kind after a deploy scrapes again; old entries expire on their own. No configuration change.

**Dice sends `expiresAt` by default (Spec 10064).** Set `DICE_SEND_EXPIRES_AT=false` to keep the old behaviour; it needs Assay v0.3.16 or later otherwise. A value other than `true` or `false` now reads as `true`, with a warning.

**Smaller API changes (Spec 10064).** `/analyze` adds `completeness`; a fractional `page` or `page_size` floors; GraphQL searches that differ only by a `resultsWanted` above the maximum share one cache entry, and the clamp logs the same warning as REST.

**Search metrics (Spec 10063).** No configuration change. `/metrics` adds `ever_jobs_searches_total{format,outcome}` (outcomes `complete`, `incomplete`, `error`, `cancelled`, `refused`) and `ever_jobs_search_duration_seconds{format}`. Use them, not `ever_jobs_http_request_duration_seconds`, to watch NDJSON searches: the HTTP histogram records those at the `201`, before the fan-out runs. The two formats time different spans: `json` times the search (cache lookup and fan-out), so a cache hit is a near-zero `complete` and a failure in the enrichment after it does not change the outcome; `ndjson` runs until the end line is written, liveness probing and the client's reading included.

**The API image no longer holds the Prisma CLI (Spec 10062).** No configuration change. The image prunes dev-optional packages, so `prisma`, `@prisma/config`, `@prisma/engines`, `effect`, `deepmerge-ts` and `typescript` are gone, and the image shrinks from 924 MB to 698 MB (local build). The generated client stays, so `EVER_JOBS_STORE=postgres` works as before. Run `npm run store:postgres:migrate` from a checkout or the builder stage, not inside the runtime image. In the repository, `npm run build` builds the API, the CLI and the MCP server without nx, ESLint is gone, and `npm run lint` no longer exists.

## 0.13.2 (2026-12-11) — clean description text (Specs 10059 and 10060)

No configuration change and no API change. `description` text from the shared converters and `stripHtmlTags` no longer holds the contents of `script`, `style`, `svg`, `noscript` or `template` elements (Spec 10059). jobindex descriptions now arrive as Markdown or plain text as requested, where 0.13.1 sent HTML as text (Spec 10060). Stored rows change only when a consumer re-ingests the job.

## 0.13.1 (2026-12-10) — dependency security fixes (Spec 10058)

No configuration change and no API change. The MCP server runs on `zod` 4.6 and the API's GraphQL module on `@graphql-tools/utils` 12.0.2, closing Dependabot alerts on both. A code that imports `@ever-jobs/models`' zod schemas sees one stricter rule: a timestamp offset needs a colon (`+02:00`, not `+0200`) and a time needs seconds.

## 0.13.0 (2026-12-10) — startupjobs, elixirjobs and larajobs deleted, a failed breaker probe once per window (Specs 10056 and 10057)

**Breaking: three retired boards are deleted (Spec 10056).**

- `startupjobs`, `elixirjobs` and `larajobs`, retired in 0.12.0, are gone with their `Site` values. A request that names one is a 400 (REST) or a `Site` enum error (GraphQL). Remove them from every `siteType` list. An `EVER_JOBS_DISABLED_SOURCES` entry naming one now warns at startup as an unknown site, as the 0.12.0 notes said; remove it.
- Startup no longer logs a `Skipping retired plugin:` line.
- An MCP `search_jobs` call that names one as `source` now fails with `Search failed: Request failed with status code 400`, where 0.12.0 returned no jobs and no error. `search_remote_jobs` is unchanged: none of the three was a remote board, so naming one there still searches every remote board.

**A failed breaker probe prints once per window (Spec 10057).** `circuit <site>: half-open → open (probe failure)` prints at warn once per site and `EVER_JOBS_LOG_REPEAT_MINUTES` window (default 60) and repeats within it at debug, so a site that stays down no longer adds a WARN line to every search. A trip (`closed → open`), `forceOpen` and the `MAX_SITES` error print every time. `EVER_JOBS_LOG_REPEAT_MINUTES=0` prints every probe failure at warn, as before. Nothing to change.

## 0.12.0 (2026-12-09) — sources that need a company input, a plugin's warn once per window, ICU-independent country names, StartupJobs, elixirjobs and larajobs retired (Specs 10050 to 10055)

**elixirjobs and larajobs are retired (Specs 10054 and 10055, Q-168 and Q-169).** Drop `elixirjobs` and `larajobs` from `EVER_JOBS_DISABLED_SOURCES` if they are there: 0.12.0 ignores them, and once 0.13.0 deletes the plugins the entries log an unknown site. Startup logs a `Skipping retired plugin:` line for each, with `retired (Q-168)` and `retired (Q-169)`. Their hourly `elixirjobs: fetch_error` and `larajobs: bad_input` ERROR lines are gone.

**Country names do not depend on ICU (Spec 10053).** No configuration change. `HM` and `TF` keep their ICU 78.3 names on any runtime, both spellings are read, and five ATS plugins send `DR Congo`, `Republic of the Congo`, `Myanmar` and `St. Helena` for those codes instead of CLDR's spellings; WTTJ's location filter now finds those countries' codes. Jobs in those countries get a new `dedupKey` once.

**StartupJobs is retired (Spec 10052, Q-167).** Drop `startupjobs` from `EVER_JOBS_DISABLED_SOURCES` if it is there: 0.12.0 ignores it, and once 0.13.0 deletes the plugin the entry logs an unknown site. Startup logs `Skipping retired plugin: StartupJobs (startupjobs) — retired (Q-167), removal target 0.13.0`. Its two WARN lines per search are gone. Glassdoor's `not sending the search request` line is at debug; its `blocked` row line stays.

**A plugin's warn prints once per window (Spec 10051).** No configuration change. During a search, a plugin's own warn line prints at warn once per site, logger and exact message within `EVER_JOBS_LOG_REPEAT_MINUTES` (default 60); repeats print at debug. `0` prints every copy, as before. A line with an id or a time in it is never collapsed. Checks that count raw WARN lines will see fewer; the per-reason lines and `Search outcome:` are unchanged.

**jsonld and notion-pages run only with a company input (Spec 10050).** No configuration change. A category or default search without `companyUrl` no longer runs them (a `companySlug`-only search selects ATS sources, so neither ran there before either), so their WARN line and their `empty` row are gone from such searches. A search naming either without the input gets a `bad_input` row, logged at warn.

## 0.11.1 (2026-12-09) — cryptojobslist sends no `companyLogo: "null"`

No configuration change. `cryptojobslist` now sends `companyLogo` only when its feed gives an absolute http(s) URL; a job without a logo has no `companyLogo`, where 0.11.0 sent the text `null`. Rows already stored with `null` stay until a client rewrites or cleans them.

## 0.11.0 (2026-12-08) — one log level per failure reason, wellfound countries, ATS "On Site", one detail loop, the Q-163 boards deleted (Specs 10044 to 10049)

**Breaking: seven retired boards are deleted (Spec 10049).**

- `iosdevjobs`, `jobsacuk`, `web3career`, `monster`, `careerbuilder`, `authenticjobs` and `careeronestop`, retired in 0.10.0, are gone with their `Site` values. A request that names one is a 400 (REST) or a `Site` enum error (GraphQL). Remove them from every `siteType` list. An `EVER_JOBS_DISABLED_SOURCES` entry naming one now warns at startup as an unknown site; remove it.
- `AUTHENTICJOBS_API_KEY`, `CAREERONESTOP_API_KEY` and `CAREERONESTOP_USER_ID` do nothing; remove them. The two "not set" startup warnings 0.10.0 still printed for these plugins are gone.

**One log level per failure reason (Spec 10044).**

- Each source that needs action logs one line, `<site>: <reason> - <detail>` (with ` @ <location>` after the reason in a multi-location search), at its reason's level: warn for a site refusing or pacing us (robots.txt, 401/403/captcha, 429, `rate_limited`), timeouts, partial results and a missing browser; error for 5xx and network failures, a dead board's 404 (`bad_input`), `unknown` (a parser bug) and a wiring bug. `ok`, `empty`, `circuit_open`, retired, outside-markets and missing-credentials sources log nothing above debug. A 403 used to log at error.
- The same site failing the same way again within `EVER_JOBS_LOG_REPEAT_MINUTES` (default 60; 0 logs every one) is logged at debug. A value outside 0 to 10080 stops the boot.
- One info line per search: `Search outcome: <n> rows - <reason> <count>, ...; act on: <site> (<reason>), ...` (at most 10 sites).
- A company board whose ATS backend is not registered logs `<site>: not_registered - <ATS> source plugin is not registered` at ERROR, read as a wiring bug. If you disable an ATS on purpose (`EVER_JOBS_DISABLED_SOURCES=ashby`), its company boards log that once per `EVER_JOBS_LOG_REPEAT_MINUTES` each (an hour by default); disable them too, or leave the `company` category out of searches.
- Moved to debug: `Starting search for <site>`, `<site>: found N jobs`, the fan-out's `search failed`, circuit, deadline and robots lines, and `HttpClient`'s per-attempt `failed <status>, retry i/n` line. **A check that reads `found N jobs` needs `LOG_LEVEL=debug`**, or the summary's counts.
- The response's scrape diagnostics, `problemSources` and `completeness` are unchanged.

**Plugins' own errors during a search print at debug (Spec 10045).**

- A plugin that catches its failure logs it with `logger.error` and reports it in its diagnostic. The API now prints that line at debug, stack included, because the search already logs the source's outcome once at its level (above). Example: Jooble's `Jooble scrape error: Rate-limit slot … not granted within 2000ms`, which printed at ERROR on every Jooble search in 0.10.0. Errors outside a search print as before.
- To see the demoted lines, set `LOG_LEVEL=debug` (or leave it unset). The CLI is unchanged.
- `LOG_LEVEL` now filters every logger, including one that logged while the modules loaded; before, such a logger kept printing every level.
- France Travail and NAV Jobs report a failed token fetch as `fetch_error` (`no access token`) instead of an empty result.

**ATS boards send "On Site" (Spec 10047).**

- Jobs from Ashby, Lever, Rippling, Workday and iSolved boards, and the 456 company boards that use them, carry `workFromHomeType: "On Site"` when the ATS marks them on-site and nothing on the job says remote or hybrid. Before, they had no work mode.

**Location fixes: Wellfound's remote countries and two parser mis-splits (Spec 10046).**

- A remote Wellfound job lists where a remote hire may live in `locations`, so most now carry the United States; before, they carried only bare city names and no country.
- `City - TX`, `City - Texas` and `City - Maharashtra` give the state, and the ZIP of `New York, NY 10001` is in `postalCode`. A client that stores `dedupKey` sees it change once for these jobs.

## 0.10.0 (2026-12-08) — keys and browser checked first, Jooble paced, Dice copies folded, boards retired and deleted (Specs 10037 to 10043)

**Dice folds exact copies and sends `postingFingerprint` (Spec 10043).**

- A staffing account that posts the same job several times within one search now gives one job, with `vacancyCount` set to the copies. Each Dice job carries `postingFingerprint` (`v1:<sha256 hex>`) so a client can recognise a repost under a new id. `DICE_FOLD_COPIES=false` turns both off. Dice's search request also asks for `clientBrandId`.
- **Until Assay reads `postingFingerprint`**, the ids of dropped copies stop arriving, and the kept id can change between runs when a group spans different pages or searches. Set `DICE_FOLD_COPIES=false` to wait for Assay. (Assay v0.3.19, released 2026-12-08, reads `postingFingerprint`, so there is nothing to wait for with it.)

**Breaking: four closed boards are deleted (Spec 10042).**

- `drupaljobs`, `functionalworks`, `crunchboard` and `androidjobs`, retired in 0.9.0, are gone with their `Site` values. A request that names one is a 400 (REST) or a `Site` enum error (GraphQL). Remove them from every `siteType` list and from `EVER_JOBS_DISABLED_SOURCES`.

**Jooble paces itself (Spec 10041).**

- Jooble's plugin now declares one request per 14.5 minutes, a 2 s queue wait and no `429` retry. **Remove the interim `EVER_JOBS_CRAWL_POLICIES` entry for `jooble`** set on 2026-12-08: the manifest replaces it. A keyword search gets at most one Jooble page (20 jobs) per slot, and Jooble shows as `rate_limited` or `partial` on most runs; its queue-timeout refusals no longer open its circuit breaker. Jooble is tagged US (the key is from jooble.org). A key from another country's Jooble site needs a different tag.
- After a restart, the robots.txt fetch to `jooble.org` no longer takes the first slot (it spends no interval where a queue-wait limit is shorter than the interval).

**The browser is probed once (Spec 10040).**

- A server without Chromium logs `No browser in this process (…); browser steps are skipped` once at the first browser use, instead of an error per search. Dice and SimplyHired skip their browser fallback; Tesla, tesla-playwright and kula_ai report `browser_unavailable`. `WELLFOUND_FETCH_MODE=browser` without a browser now fails fast with `browser_unavailable`. Install Chromium (`npx playwright install chromium`, or only the headless shell) to keep the fallbacks. The check runs once per process: restart after installing a browser, or after a probe launch that failed for a passing reason (memory pressure, a launch timeout).

**Keyed sources without credentials are skipped (Spec 10040).**

- The 14 sources that need an API key no longer run, warn and fail on every search when their key is unset. The server logs one line at startup, `Sources without credentials: …`, and their own "not set" warnings are gone. A source with part of its keys (Adzuna's id without its key, say) still runs and warns as before. A request's `auth.<site>` still enables a source per request. A search that names such a source gets a `per_source` row `{ reason: "not_registered", detail: "missing credentials" }`, outside `problemSources`.

**nodesk returns jobs again (Spec 10039).**

- It reads NoDesk's RSS feed: the newest 10 jobs, plain-text descriptions, no location or tags. Job ids change to `nodesk-<slug>`; nodesk returned nothing before, so no stored job is affected.

**Seven boards retired (Spec 10038).**

- `iosdevjobs`, `jobsacuk`, `web3career`, `monster`, `careerbuilder`, `authenticjobs` and `careeronestop` cannot return jobs within the crawl policy (Q-163). The server logs `Skipping retired plugin: … — retired (Q-163), removal target 0.11.0`. Drop them from `EVER_JOBS_DISABLED_SOURCES` and from any `siteType` list: 0.11.0 deletes them, and naming one then is a 400. The `CAREERONESTOP_*` and `AUTHENTICJOBS_API_KEY` settings do nothing.

**The `Markets:` startup line counts the per-request boards (Spec 10037).**

- With `EVER_JOBS_MARKETS` set, the line reads `Markets: US (32 boards not registered, 4 checked per request)` instead of `Markets: US (33 boards outside)`. The four are indeed, glassdoor, adzuna and careerjet: registered, and run only for a request whose `country` they search inside the markets. Update a log alert that matched the old text.

**Jooble is skipped in list mode (Spec 10037).**

- A search with no `searchTerm` no longer calls Jooble: it reports `keyword_required`, as StepStone does. This keeps a full sync from spending Jooble's 100-a-day quota on a request its API refuses.

**Smaller changes (Spec 10037).**

- A bad `DICE_SEND_EXPIRES_AT` or `DICE_MAX_DETAIL_FETCHES` value warns once per process instead of on every Dice search.
- With `EVER_JOBS_MARKETS` naming a country bayt reaches through its international page (Jordan, Lebanon, Algeria, Tunisia, Iraq, Palestine, Libya, Sudan, Syria, Yemen), bayt is now registered.

## 0.9.0 (2026-12-08) — markets, every country, decoded fields, closed and deleted boards (Specs 10029 to 10036)

**Breaking: naukri, joinrise and echojobs are deleted (Spec 10036).**

- Retired in 0.8.0, they are now gone: their `Site` values too. A request that names one is a 400 (REST) or a `Site` enum error (GraphQL). Remove them from every `siteType` list and from `EVER_JOBS_DISABLED_SOURCES`.

**Four closed boards retired (Spec 10035).**

- `drupaljobs`, `functionalworks`, `crunchboard` and `androidjobs` are retired: each board has closed (checked 2026-12-08). The server logs `Skipping retired plugin: … — retired (Q-162), removal target 0.10.0`; drop them from `EVER_JOBS_DISABLED_SOURCES` if listed there.

**HTML entities decoded in short fields (Spec 10034).**

- Titles, company names, location text, industry, department and team arrive with HTML entities decoded once. A client that decoded them itself keeps working: decoding text with no entities changes nothing. Job keys change once for a job whose title, company or location held an entity; flush a shared search cache at the upgrade.
- New runtime dependency `entities` 9.0.0 (ESM-only; Node 26 loads it). An image built from this tree installs it with the other root dependencies.

**`EVER_JOBS_MARKETS` selects the boards a deployment serves (Spec 10032).**

- **New setting, off by default.** `EVER_JOBS_MARKETS` names the countries this deployment serves, as comma-separated ISO 3166-1 alpha-2 codes (`US`, `us, ca`). Unset or blank keeps every board. With `US`, 33 boards are not registered: the nine non-US boards (reed, jobsacuk, arbeitsagentur, francetravail, jobtechdev, navjobs, canadajobbank, landingjobs, arbeitnow) and the 24 regional boards (bayt, bdjobs, berlinstartupjobs, djinni, duunitori, eurojobs, germantechjobs, getonboard, guardianjobs, habrcareer, hasjob, headhunter, infojobs, internshala, jobindex, jobsch, jobsdb, jobsinjapan, jobstreet, mycareersfuture, nofluffjobs, solidjobs, stepstone, swissdevjobs). The log shows `Skipping out-of-market plugin: …` for each, then `Markets: US (33 boards outside)`, and a `regional` category search returns almost nothing. The full list is `SOURCE_MARKETS` in `packages/plugin/src/config/source-markets.ts`. Indeed, glassdoor, adzuna and careerjet stay registered and run only for a request whose `country` they search in the US (the default `USA` does). The boards researched on 2026-12-08 and the 24 regional boards (bayt, stepstone, jobstreet and the rest, Spec 10033) carry a tag. Company boards are global: their recorded jobs are too few to place a multinational, so a US deployment still runs them and relies on the client's per-job country filter.
- **A code that is not ISO alpha-2 stops the boot** (`USA` or `United States` instead of `US`).
- **No flush when the markets change:** they are part of the search cache key. `GET /health` shows them.

**Every country a job is open to (Spec 10031).**

- **`locations` keeps every country.** A job open to several countries (`["Canada","United States"]`, "US or Canada", Himalayas' `locationRestrictions`) used to carry only the first; it now carries each, and `location` is unchanged. A client that filters jobs by country should read `locations`, not only `location`.
- **Job keys change once** for a non-remote posting listed in several countries: `canonicalJobId` and `dedupKey` now name each country. Remote postings keep the `remote` key. A client that stores these keys sees such a posting once under a new key. Flush a shared search cache at the upgrade, or results cached by 0.8.0 keep the old keys until `CACHE_EXPIRY`.

**`LOG_LEVEL` works, and the `DEFAULT_*` settings are removed (Spec 10030).**

- **`LOG_LEVEL` now filters the API's log** (Spec 10030). Before, Nest printed every level whatever it said. It takes `error`, `warn`, `info`, `debug` or `verbose` (any case), each printing that level and every more severe one. Unset or blank still prints every level. A deployment that sets `LOG_LEVEL=info` (the upstream Kubernetes example does; `docker-compose.yml` did before this release and is now blank) stops seeing debug lines, including the robots.txt fetch timings and per-source notes; unset it or set `debug` to keep them. Any other value stops the boot: `LOG_LEVEL="<value>" is not error, warn, info, debug or verbose`.
- **`DEFAULT_SITE_NAMES`, `DEFAULT_RESULTS_WANTED`, `DEFAULT_DISTANCE`, `DEFAULT_DESCRIPTION_FORMAT` and `DEFAULT_COUNTRY` are removed** (Spec 10030). Nothing ever read them: a request's defaults come from the request (`resultsWanted` 15, `distance` 50, `country` USA, `descriptionFormat` markdown) and a search must name its sources (Spec 10014). Nothing changes for a search. The server logs `<name> has no effect and was removed in 0.9.0 (Spec 10030)` once at startup for each one still set; remove them. A bad `DEFAULT_RESULTS_WANTED` or `DEFAULT_DISTANCE` no longer stops the boot.

**Dice expiry dates behind a setting (Spec 10029).** Dice can send `expiresAt` from its job pages. Details: [`API_CHANGELOG.md`](./API_CHANGELOG.md), `[0.9.0]`.

- **Leave `DICE_SEND_EXPIRES_AT` unset (off) until Assay `v0.3.16` is live** (Q-160). Only Dice jobs whose page was fetched or cached carry an expiry, so most runs send none for a given row; Assay before `v0.3.16` writes null over a stored `expires_at` when a run sends none, and its column would flip between a date and null. Turn it on (`true`) once the Assay session reports `v0.3.16` live. Off, Dice sends exactly what it sent in 0.8.0.
- **No cache flush needed to turn it on.** The detail cache keeps the expiry whatever the setting, so turning it on applies it to cached pages at once.
- **Turning it off again** (for example, rolling Assay back before `v0.3.16`): a shared Redis search cache keeps serving results with `expiresAt` until they expire (`CACHE_EXPIRY`), so flush it. An in-memory cache is emptied by the restart.

### New Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVER_JOBS_MARKETS` | unset (every board) | The countries this deployment serves, comma-separated ISO 3166-1 alpha-2 codes; boards that serve only other countries are not registered; a code that is not ISO alpha-2 stops the boot (Spec 10032) |
| `DICE_SEND_EXPIRES_AT` | unset (`false`) | `true` sends a Dice job page's `validThrough` as `expiresAt`; any value but `true` or `false` is read as `false` with a warning (Spec 10029) |

### Changed Environment Variables

| Variable | Change |
| --- | --- |
| `LOG_LEVEL` | Now filters the log (`error`, `warn`, `info`, `debug`, `verbose`). Unset still prints every level; `info` now hides debug lines; any other value stops the boot (Spec 10030) |

### Removed Environment Variables

| Variable | Replacement |
| --- | --- |
| `DEFAULT_SITE_NAMES` | None; name the sources in each request (`siteType`, `siteCategories`, …) |
| `DEFAULT_RESULTS_WANTED`, `DEFAULT_DISTANCE`, `DEFAULT_DESCRIPTION_FORMAT`, `DEFAULT_COUNTRY` | None; send `resultsWanted`, `distance`, `descriptionFormat`, `country` in the request |

## 0.8.0 (2026-12-08) — retired sources, expiry dates, a robots.txt fetch cap (Specs 10022 to 10028)

- **Breaking: `EVER_JOBS_EMPTY_SEARCH=allow` is removed** (Spec 10026, Q-154). A server with `EVER_JOBS_EMPTY_SEARCH=allow` does not boot; the error says the setting was removed. Unset it (or set `refuse`, still accepted): a search that names no source is always a 400. A caller that relied on `allow` sends `siteCategories: ["job-board","niche","regional","remote","government","freelance","company"]` to search every default source, which any release since Spec 1720 accepts, so update the caller before upgrading. Production never set it, and Assay, the MCP server and the CLI already name their sources.
- **naukri, joinrise and echojobs are retired** (Spec 10022, Q-159). The server logs `Skipping retired plugin: …` for each at startup and never registers them; no setting re-enables them, and 0.9.0 deletes them. You may drop them from `EVER_JOBS_DISABLED_SOURCES` (a retired id there is harmless and not reported as a typo). *Corrected 2026-12-08 (Spec 10030):* this bullet also told you to drop them from `DEFAULT_SITE_NAMES`; nothing reads that setting, so it needs no edit (0.9.0 removes it).
- **A named site that is not registered gets a row.** A request naming a retired site, one listed in `EVER_JOBS_DISABLED_SOURCES`, or one with no plugin gets a `not_registered` `per_source` row instead of nothing, and the log line `Unknown site: <site>` becomes `<site> not registered: <detail>`. Details: [`API_CHANGELOG.md`](./API_CHANGELOG.md), 2026-12-08. A site disabled by `EVER_JOBS_DISABLED_SOURCES` and named in `siteType` is treated like a retired one: its row is not in `problemSources`, because it never ran, so a client that expires postings for every source missing from `problemSources` would expire that site's postings. Assay sends no `siteType` and sees no new row.
- **`include_raw` or `deadline_ms` with a retired source is a 400.** Both need exactly one source, and a retired one is not registered, so `siteType: ["naukri"]` with either now gets `… requires exactly one source; got 0`.
- **A shared Redis cache keeps 0.7.0's entries** until they expire (`CACHE_EXPIRY`). Until then a request naming a retired source may still get its cached jobs, and cached jobs carry no `expiresAt`. Flush the cache at the upgrade if that matters.
- **A robots.txt fetch is capped at 10 s** (Spec 10023, new variable `EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS`, default `10000`; `0` = no cap, the default under `legacy`). Under `robotsTxt: crawl-delay` or `respect`, a host that does not answer its robots.txt now costs a request 10 s instead of the request timeout (60 s), and is refused as `robots_unreachable` for the 5-minute error TTL as before. A robots.txt that answers in 10 to 60 s was used before and is now unreachable: each such host logs `robots.txt <url> did not answer within 10000 ms (EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS); retried after the error TTL` at `log` level, once per 5 minutes; raise the value, or set `0`, if one matters. A cap hit does not cool the bucket, even with `EVER_JOBS_CRAWL_SERVER_ERROR_COOLDOWN_MS` (or a host policy with a cool-down) on; the cached unreachable entry is its penalty. Browser navigations take the same cap.
- **Detail phases end before the search's deadline** (Spec 10024, Q-158). Dice, Wellfound, SimplifyJobs and JobsByLevel spend at most 45 s on job pages, and now never past the search deadline minus 5 s; a phase that opens with less than 5 s left fetches nothing and keeps its list jobs and cached details. 0.7.0's advice to set `*_MAX_DETAIL_FETCHES=0` when `EVER_JOBS_FANOUT_DEADLINE_MS` is under about 50 s no longer applies; drop it if you only set it for that. A third location of a multi-location search at the default 120 s deadline now returns its list jobs too.
- **Expiry dates, and closing dates out of `datePosted`** (Spec 10025). Jobs may carry `expiresAt` (ISO UTC, ending in `Z`): Himalayas and bdjobs where the source sends one, varbi, tribepad, hireserve and applied where the page shows a closing date. Those four now send `datePosted: null`, so within each of those sites the jobs keep the source's order instead of following the closing date, and with `dedup=true` the job kept for a cluster changes only between two jobs of the same one of those sites (across sources the site name decides first, as before); ids are unchanged. The MCP results gain `expires_at` and `description_complete`, and the CLI CSV two trailing columns, `expiresAt` and `descriptionComplete`: a CSV reader that checks the column count sees two more. No setting. **Assay:** its `expires_at` column fills for those sources, and its cleanup counts a row past its expiry as expired, so `JOBS_CLEANUP_MODE=delete` removes rows past their expiry. Best-for-me already leaves expired jobs out (Assay `v0.3.14`); the mode is Assay's call. A run that sends no `expiresAt` writes null over a stored one, which is why Dice does not send it yet (Q-160).
- **fourdayweek reads its v2 API** (Spec 10027, Q-156). It returns jobs again under `robotsTxt: respect`, one request a second, with ids `4dayweek-<UUID>`, full descriptions, skills, work mode and salaries. No setting. **Assay:** keys a job on its id, so any fourdayweek row stored before the refusal does not match a new one and ages out under its stale cleanup rule; new rows arrive with descriptions and skills.

### New Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS` | `10000` (`0` under `legacy`) | Cap on one robots.txt fetch in ms, applied as the smaller of it and the request timeout; `0` = no cap (Spec 10023) |

### Removed Environment Variables

| Variable | Replacement |
| --- | --- |
| `EVER_JOBS_EMPTY_SEARCH=allow` | None; the server refuses to boot with it. Name the sources, or send the seven default `siteCategories` (Spec 10026) |

## 0.7.0 (2026-12-08) — full descriptions from job pages (Specs 10015 to 10021)

Dice, Wellfound and SimplifyJobs now fetch up to 25 job pages a scrape (one at a time; 1 s, 3 s and 2 s apart; at most 45 s) and keep each description 7 days in process; JobsByLevel reads up to 25 `get_job` details a scrape and keeps them 7 days. BuiltIn reads only robots-allowed search pages and returns jobs again under `respect`. What clients see change: [`API_CHANGELOG.md`](./API_CHANGELOG.md), 2026-12-07.

- **Memory.** Each detail cache holds at most 2,000 entries (JobsByLevel 2,500) of up to 50,000 characters: about 200 MB each, about 850 MB for the four, worst case. Captured descriptions put a full cache at 20 to 30 MB. Check the pod's memory limit against the worst case.
- **Deadline.** A Dice, Wellfound or SimplifyJobs scrape can run up to 45 s longer. With `EVER_JOBS_FANOUT_DEADLINE_MS` under about 50 s, set their `*_MAX_DETAIL_FETCHES` to `0` (Q-158).
- **After a restart** the caches are empty, so the first searches spend their full fetch budgets.
- **Assay** must run `v0.3.12` or later first: it keeps a complete description when a later search sends a snippet or none (Spec 10015 §4.1). Tell the Assay session before rolling back to a release that stops sending `descriptionComplete`.

### New Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `DICE_MAX_DETAIL_FETCHES` | unset (the request's budget, 25) | Cap on Dice job pages fetched per scrape; `0` = search summaries only (Spec 10018) |
| `WELLFOUND_MAX_DETAIL_FETCHES` | unset (25) | Cap on Wellfound job pages per scrape; `0` = no descriptions (Spec 10019) |
| `SIMPLIFYJOBS_MAX_DETAIL_FETCHES` | unset (25) | Cap on SimplifyJobs job pages per scrape; `0` = no descriptions or skills (Spec 10020) |
| `JOBSBYLEVEL_DETAIL_CACHE_TTL_MS` | `604800000` | How long a `get_job` detail is kept, 0 to 30 days; `0` = no cache (Spec 10021) |

## Unreleased (2026-12-06) — a search must name its sources (Spec 10014)

A search with no `siteType`, no resolving `companyDomain`, no ATS `companyUrl`, no `companySlug` and no `siteCategories` is now a 400 instead of a crawl of every non-ATS source. Details: [`API_CHANGELOG.md`](./API_CHANGELOG.md).

- **A caller that wants every default source** sends `siteCategories: ["job-board","niche","regional","remote","government","freelance","company"]`. Any release since Spec 1720 accepts it, so update the caller first.
- **A caller you cannot update yet:** set `EVER_JOBS_EMPTY_SEARCH=allow` until it is. The setting is removed one release after Assay ships its change (Q-154).

### New Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVER_JOBS_EMPTY_SEARCH` | `refuse` | `allow` lets a search that names no source crawl every non-ATS source, as before; any other value stops the boot (Spec 10014) |

## Unreleased (2026-10-08) — SIGTERM drains in-flight searches (Spec 1753)

SIGTERM now fails `GET /ready` (new), refuses new requests with 503, lets in-flight requests
(open NDJSON crawls included) finish, then runs the shutdown hooks and exits 0. Before, the
signal was ignored (the image runs `node` as PID 1) and the pod was SIGKILLed at the end of its
grace period, cutting every open stream. Details: [`DEPLOYMENT.md`](./DEPLOYMENT.md#graceful-shutdown-spec-1753).

- **Kubernetes:** point `readinessProbe` at `/ready` (keep `livenessProbe` on `/health`), add a
  short `preStop` sleep (5-10 s), and set `terminationGracePeriodSeconds` ≥ preStop + drain
  timeout + ~20 s — **460** with `EVER_JOBS_FANOUT_DEADLINE_MS=400000` and a 10 s preStop.
  Without a longer grace period the drain is cut at 30 s, as before.
- **docker compose:** set `stop_grace_period` the same way (its default is 10 s).
- **You want the old immediate stop:** `EVER_JOBS_SHUTDOWN_DRAIN_TIMEOUT_MS=0` (readiness still
  flips and new requests are still refused, but nothing waits).

### New Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVER_JOBS_SHUTDOWN_DRAIN_TIMEOUT_MS` | fan-out deadline + `30000` (`150000`; `430000` at `EVER_JOBS_FANOUT_DEADLINE_MS=400000`) | Longest wait for in-flight requests after SIGTERM. `0` = do not wait (Spec 1753) |

## Unreleased (2026-09-27) — the shipped recipes no longer turn the cache on

The app has defaulted `ENABLE_CACHE` to `false` for a while (`apps/api/src/config/configuration.ts`),
but the published image (`Dockerfile` `ENV ENABLE_CACHE=true`), both compose files
(`${ENABLE_CACHE:-true}`) and the example manifest `.deploy/k8s/k8s-manifest.prod.yaml` still switched
it on. They now match the app: no caching unless you opt in.

- **You relied on the image's cache:** set `ENABLE_CACHE=true` (and `CACHE_EXPIRY` if you changed it).
- **You set `ENABLE_CACHE` explicitly:** nothing changes.
- A static test (`scripts/__tests__/shipped-defaults.spec.ts`) keeps the recipes in line with the app
  defaults for `ENABLE_CACHE` and `EVER_JOBS_PERSIST_SEARCH`.

## Unreleased (2026-09-26) — list mode, NDJSON, store selection, 84 company sources (Specs 1720-1752)

Merged in PR #101 (with #98, #99, #100). Full list: [`API_CHANGELOG.md`](./API_CHANGELOG.md).

- **You relied on searches being persisted with no store selected:** set `EVER_JOBS_PERSIST_SEARCH=true`. Unset, it is now `false` for the `memory` store.
- **You want a durable corpus:** set `EVER_JOBS_STORE=sqlite` with `EVER_JOBS_STORE_SQLITE_PATH`, or `EVER_JOBS_STORE=postgres` with `EVER_JOBS_STORE_DATABASE_URL` (or `DATABASE_URL`). For Postgres, run `npm run store:postgres:generate && npm run store:postgres:migrate` once. Persistence then defaults on. A missing or invalid value fails the boot with an `ERR_STORE_*` code.
- **You set `GREENHOUSE_API_KEY`:** also set `GREENHOUSE_HARVEST_BOARD` to your own board token. Otherwise the key is no longer used and every board reads its public API.
- **You use ReliefWeb:** request an app name (https://apidoc.reliefweb.int/parameters#appname) and set `RELIEFWEB_APPNAME`. Without one the source returns no jobs and a `bad_input` diagnostic.
- **You send `resultsWanted` above 1000, or crawl the whole catalogue:** raise `EVER_JOBS_MAX_RESULTS_WANTED` / `EVER_JOBS_MAX_JOBS_PER_SEARCH` together with the heap and the container memory limit (≈ 36 KiB of heap per job held, measured — Spec 1720 FR-13 (d)). Fetch list mode with `?format=ndjson`, not `?paginate=true`.
- **You use `?liveness=true` on unpaginated results of more than 100 jobs:** raise `EVER_JOBS_LIVENESS_MAX_URLS` (or set `0`). `EVER_JOBS_LIVENESS_ENABLED=false` refuses probing altogether.
- **You set `EVER_JOBS_SEARCH_DEADLINE_MS`:** it still works; `EVER_JOBS_FANOUT_DEADLINE_MS` is the preferred name and wins when both are set (default `120000`). The Workday time budget is capped at 3/4 of it.
- **You store postings keyed on `jobUrl` or `id`:** expect one-time changes for SmartRecruiters, NAV, ReliefWeb, four ATS plugins and Workday postings without a detail response (table in `API_CHANGELOG.md`). Upsert Workday postings on `id`.
- **You call `workday` directly:** keyword searches are now filtered by Workday, only the first 50 postings per scrape get a description, and `companyName` is the tenant token. For full enrichment set `WORKDAY_MAX_DETAIL_FETCHES` ≥ `resultsWanted` and raise or disable `WORKDAY_SCRAPE_TIME_BUDGET_MS` together with the fan-out deadline.
- **The 84 new company plugins run in the default fan-out.** Nothing to set. If the 55 Workday-backed ones misbehave, append the tokens from [`DEPLOYMENT.md`](./DEPLOYMENT.md) to `EVER_JOBS_DISABLED_SOURCES` and restart.
- **A proxy sits in front of the API:** NDJSON sends `X-Accel-Buffering: no` and a progress line at most every 10 s until the first job line; the proxy must neither buffer the response nor time out an idle connection sooner.
- **Your cache is Redis-backed:** the REST search entry moved to `endpoint: "search-v2"`; expect one cold-cache cycle after deploy.

### New Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVER_JOBS_FANOUT_DEADLINE_MS` | `120000` | Fan-out deadline, ms: no source starts after it, and in-flight ones are abandoned. `0` = none. Falls back to `EVER_JOBS_SEARCH_DEADLINE_MS` (Spec 1721) |
| `EVER_JOBS_MAX_RESULTS_WANTED` | `1000` | Per-source clamp on `resultsWanted`. `0` = no cap (Spec 1720) |
| `EVER_JOBS_MAX_JOBS_PER_SEARCH` | `40000` | Raw jobs after which no further source starts. `0` = no cap (Spec 1720) |
| `EVER_JOBS_CACHE_MAX_JOBS` | `5000` | Largest raw fan-out written to the search cache. `0` = never cache (Spec 1720) |
| `EVER_JOBS_LIVENESS_ENABLED` | `true` | `false`/`0`/`no`/`off` = never probe, even on `?liveness=true` (Spec 1723) |
| `EVER_JOBS_LIVENESS_MAX_URLS` | `100` | Liveness probes per request. `0` = no cap (Spec 1723) |
| `EVER_JOBS_STORE_PLUGIN` | (unset) | Alias for `EVER_JOBS_STORE`; a conflict between the two fails the boot (Spec 1722) |
| `EVER_JOBS_STORE_SQLITE_PATH` | (unset) | SQLite file, required for `EVER_JOBS_STORE=sqlite`; `EVER_JOBS_SQLITE_PATH` is also read (Spec 1722) |
| `EVER_JOBS_STORE_DATABASE_URL` | (unset) | Postgres URL, required for `EVER_JOBS_STORE=postgres`; falls back to `DATABASE_URL` (Spec 1722) |
| `EVER_JOBS_STORE_BATCH_SIZE` | `500` | sqlite/postgres: rows per write statement or transaction, 1-5000 (Spec 1722) |
| `EVER_JOBS_STORE_TX_TIMEOUT_MS` | `30000` | postgres: Prisma interactive-transaction timeout (Spec 1722) |
| `EVER_JOBS_STORE_TX_MAX_WAIT_MS` | `10000` | postgres: wait for a pool connection (Spec 1722) |
| `EVER_JOBS_PERSIST_SEARCH` (default changed) | unset: `false` for memory, `true` for an explicit sqlite/postgres | Persist search results; was `true` (Spec 1722) |
| `EVER_JOBS_CLASSIFY_CAREER_LEVEL` | `true` | `false` removes `careerLevel`; a `careerLevels` filter is still honoured (Spec 1730) |
| `WORKDAY_MAX_DETAIL_FETCHES` | `50` | Workday detail requests per board scrape. `0` = none (Spec 1736) |
| `WORKDAY_SCRAPE_TIME_BUDGET_MS` | `90000` | Budget per board scrape, capped at 3/4 of the fan-out deadline. `0` = none (Spec 1736) |
| `RELIEFWEB_APPNAME` | (unset: `ever-jobs`) | ReliefWeb's pre-approved app name; without one ReliefWeb answers 403 (Spec 1752) |
| `GREENHOUSE_HARVEST_BOARD` | (unset) | The only board `GREENHOUSE_API_KEY` is used for (Spec 1735 §4.5) |

## v0.0.x → v0.1.0

### Breaking Changes

None — this is the initial featured release.

### Steps

1. Pull the latest code
2. Install new dependencies:
   ```bash
   npm install
   ```
3. Copy new environment variable template:
   ```bash
   cp .env.example .env
   ```
4. Review and update your `.env` with desired settings
5. Rebuild:
   ```bash
   npm run build
   ```
6. If using Docker, rebuild the image:
   ```bash
   docker compose build --no-cache
   docker compose up -d
   ```

### New Environment Variables

The following env vars are new in v0.1.0 (all optional with sensible defaults):

| Variable               | Default | Purpose                        |
| ---------------------- | ------- | ------------------------------ |
| `ENABLE_API_KEY_AUTH`  | `false` | Enable API key authentication  |
| `API_KEYS`             | (empty) | Comma-separated valid API keys |
| `RATE_LIMIT_ENABLED`   | `false` | Enable rate limiting           |
| `RATE_LIMIT_REQUESTS`  | `100`   | Max requests per window        |
| `RATE_LIMIT_TIMEFRAME` | `3600`  | Window size in seconds         |
| `ENABLE_CACHE`         | `false` | Enable response caching        |
| `CACHE_EXPIRY`         | `3600`  | Cache TTL in seconds           |
| `CORS_ORIGINS`         | `*`     | Allowed CORS origins           |
| `LOG_LEVEL`            | `info`  | Logging level                  |
| `ENABLE_SWAGGER`       | `true`  | Enable Swagger UI              |

## Applying Patch Releases

```bash
git pull origin main
npm install
npm run build
# or with Docker:
docker compose build
docker compose up -d
```
