# Spec 10016 — BuiltIn on robots-allowed path search pages

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10016 |
| Status       | done |
| Area         | `@ever-jobs/source-builtin` |
| Last updated | 2026-12-07 |

Plan 8 Phase B ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); owner decision D2 in [Q-155](../../../docs/questions.md); findings F2, F2b, F2c, F15 and F16 in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md). Figures are labelled **read** (from code, with the place), **measured** (a request or a script over the captures), **inferred** or **guess**.

## 1. Problem

BuiltIn has returned no jobs in production since `EVER_JOBS_CRAWL_ROBOTS_TXT=respect` went live on 2026-12-06.

- Every URL the plugin builds carries `?search=` (`builtin.service.ts`, `scrapeApi` and `scrapeHtml`, read). Built In's robots.txt has `Disallow: /jobs*?search=`, so `HttpClient` refuses each request. Production logged `builtin: found 0 jobs` on 25 of 25 keyword runs (F2b, measured).
- Under `off`, the card parser still finds the cards but reads null description, location and salary on all 25 (F2, measured): its selectors no longer match the page.
- The plugin sleeps itself (`randomSleep`), sends a Chrome User-Agent (`BUILTIN_HEADERS`), and swallows page errors, so a failed search looks like an empty board (F2c, read). It sits on the `pacing` and `noServiceSpec` lists of `scripts/__tests__/fixtures/plugin-rules-baseline.json` and has no tests.
- 7 of the 10 `BUILTIN_LOCATIONS` slugs are disallowed (`/jobs*seattle`, `/jobs*san-francisco` and five more; F15, measured).

Assay holds 3,453 BuiltIn rows, last written 2026-12-06 02:02 UTC (F14).

## 2. Decision and its risk

The owner kept BuiltIn on path search (D2, Q-155, 2026-12-07). Built In's Community Terms of Use (May 23, 2025) §3(f) forbid access "through the use of bots, spiders, scrapers, web crawlers, indexing agents, or other automated devices or mechanisms" (F16, read). This spec makes the plugin robots-compliant; it does not make it compliant with those terms. The owner accepted that risk in Q-155. The line Trommel holds is Q-150's: an honest identity and robots.txt.

## 3. What the live site shows (2026-12-07, 23:55 UTC)

Seven requests to `builtin.com`, one at a time about 3 s apart, User-Agent `Ever Jobs research`, all 200 (measured):

| # | URL | Bytes |
| --- | --- | --- |
| 1 | `/robots.txt` | 7,802 |
| 2 | `/jobs/dev-engineering/search/software-engineer` | 303,433 |
| 3 | `/jobs/dev-engineering?page=2` | 358,459 |
| 4 | `/jobs/dev-engineering/search/data-engineer` | 312,743 |
| 5 | `/jobs/data-analytics/search/data-engineer` | 315,734 |
| 6 | `/jobs/sales/search/sales-engineer` | 322,336 |
| 7 | `/jobs/remote/dev-engineering/search/software-engineer` | 308,150 |

Each page held 25 cards. Each page's embedded state names its `criteria` (measured):

| Page | `categories` | `subCategories` | `search` | `remotePreferences` |
| --- | --- | --- | --- | --- |
| dev-engineering, search software-engineer | 8 | 58 | `software engineer` | empty |
| dev-engineering page 2 (no path search) | 8 | 58 | `software engineer` | empty |
| dev-engineering, search data-engineer | 8 | 58 | `data engineer` | empty |
| data-analytics, search data-engineer | 4 | empty | `data engineer` | empty |
| sales, search sales-engineer | 19 | empty | `sales engineer` | empty |
| remote/dev-engineering, search software-engineer | 8 | 58 | `software engineer` | `2` |

**The category filters the results.** The data-engineer search under `dev-engineering` and under `data-analytics` share 0 of 25 job ids (measured). Under `dev-engineering` the titles are software roles with "data" in them (8 of 25 contain the phrase "data engineer"); under `data-analytics` all 25 contain it. Round 2's single sample saw `criteria.categories: null` and inferred the segment was ignored (F15); today's pages contradict that. So `BUILTIN_TERM_CATEGORIES` sends each term to the category whose jobs it names (section 4.2).

**The path segment `remote/` filters to remote work** (`remotePreferences: "2"`; the page is self-canonical; 16 of its 25 cards say `Remote` and the rest `Remote or Hybrid` or `In-Office or Remote`, measured).

**Card fields across the six job pages (150 cards, measured):**

| Field | Where on the card | Seen |
| --- | --- | --- |
| Job id | `id="job-card-<n>"`; the title link `/job/<slug>/<n>` | 150 of 150 |
| Title, URL | `[data-id="job-card-title"]` | 150 |
| Company, company URL | `[data-id="company-title"]` | 150 |
| Work mode | the `span.font-barlow` next to the `fa-house-building` icon | 149 (`Hybrid` 62, `In-Office` 36, `Remote` 19, `In-Office or Remote` 16, `Remote or Hybrid` 16) |
| Location | the span next to `fa-location-dot`; "N Locations" carries the list in `data-bs-title` of `[aria-label="Job locations"]` as `<div>` entries | 150; "N Locations" on 27 |
| Salary | the span next to `fa-sack-dollar`: `150K-225K Annually`; one `36K-37K Hourly`; one `50-55 Annually` | 110 |
| Summary | the `div.fs-sm` inside `#drop-data-<n>` | 150 |
| Top Skills | the `span.mx-sm` entries after `Top Skills:` | 149; duplicates inside a card (`Git, Git` on 12904833) |
| Posted | `2 Days Ago`, `Yesterday`, `Reposted 4 Hours Ago` | 150 (not parsed: relative text only) |

The pages carry no `JobPosting` JSON-LD (an `ItemList` of 25 `ListItem`s only, measured). Every page is ordered newest first (F15).

## 4. Contract

### 4.1 URLs

`builtInSearchUrl(searchTerm: string | undefined, page: number, remote = false): string | null`

| Mode | URL |
| --- | --- |
| term set | `https://builtin.com/jobs[/remote]/<category>/search/<slug>[?page=N]` |
| no term (list mode) | `https://builtin.com/jobs[/remote]/dev-engineering[?page=N]` |

- `?page=N` only for `N >= 2`. No URL ever carries a `search` query parameter, in any position (`?page=2&search=x` slips past the matcher and is against the rule's intent, F15).
- `slug`: the term with accents stripped (NFKD), lower-cased, `++` to `pp`, `#` to `-sharp`, every run of other characters outside `[a-z0-9]` to `-`, trimmed of `-` (`c++` to `cpp`, `c#` to `c-sharp`, `node.js` to `node-js`, `ux/ui` to `ux-ui`). An empty slug is list mode.
- `remote` is `true` when the request sets `isRemote` or its `location` contains `remote`. Every other location is ignored (BuiltIn is national by default); the city slugs are dropped.
- Returns `null` when the path matches any of `BUILTIN_REFUSED_PATH_PATTERNS`: the `Disallow` rules for `/jobs` in the `User-agent: *` group of the dated robots fixture, as regular expressions. Those rules are substrings (`/jobs/*other`, `/jobs/*travel`, `/jobs/*retail` …), so a term such as `other` is refused before any request; the scrape returns no jobs with `ScrapeDiagnostics('robots_disallowed', …)`. `HttpClient`'s own robots check stays the authority; the list keeps the plugin from sending a request it knows is refused.

### 4.2 `BUILTIN_TERM_CATEGORIES`

A slug-keyed record, default `dev-engineering`. Measured: data engineer (section 3). The other entries are inferred from the category names Built In links (`data-analytics`, `design-ux`, `product`, `marketing`, `sales`, `project-management`, `content`, `finance`) and are not each measured:

| Category | Slugs (of Assay's 54 terms) |
| --- | --- |
| `data-analytics` | `data-scientist`, `data-engineer`, `data-analyst`, `business-intelligence-analyst`, `data-science-intern` |
| `design-ux` | `product-designer`, `ux-designer`, `ui-designer`, `ux-researcher`, `graphic-designer` |
| `product` | `product-manager`, `director-of-product` |
| `marketing` | `marketing-manager` |
| `sales` | `sales-engineer`, and any other slug containing `sales-engineer` (`senior-sales-engineer`), since `/jobs/*dev-engineering/*sales-engineer` is disallowed |
| `project-management` | `project-manager`, `scrum-master` |
| `content` | `technical-writer` |
| `finance` | `quantitative-researcher`, `quantitative-trader`, `quantitative-trader-intern`, `quantitative-analyst` |

Every other term, the user's own included, goes to `dev-engineering`, whose search is limited to its subcategory 58 (software engineering, measured).

### 4.3 Paging and bounds

- Up to `ceil(resultsWanted / 25)` pages, at most 40, stopping early on a page with fewer than 25 cards or no new job id.
- `BUILTIN_LIST_TIME_BUDGET_MS = 45_000` from the scrape's start; the page loop stops when it is spent, or when the scrape's abort signal (`getScrapeContext()?.signal`) fires, and returns what it has.
- Results are capped at `resultsWanted`.
- `BUILTIN_CRAWL_POLICY = { maxConcurrentPerHost: 1, minIntervalMs: 1000 }`, declared as `crawl:` in `@SourcePlugin`: pages one at a time, a second apart, which is what the terms' "unreasonably … large load" clause argues for. A 100-result keyword run is 4 requests. A list-mode run at 1,000 results is 40 requests, about 45 s at that pacing (inferred from 0.22 s per page, measured); the time budget is what ends it.
- Requests per day from Assay: 96 keyword runs at 4 pages is 384, plus one nightly full sync at 40 (inferred from Assay's 15-minute cron).
- No User-Agent of its own: the plugin sends the global honest identity.

### 4.4 Card mapping

`parseBuiltInCards(html: string): JobPostDto[]`

| `JobPostDto` | From the card |
| --- | --- |
| `id` | `builtin-<n>`, `<n>` the numeric job id (was a hash of the URL; ids change once) |
| `title`, `jobUrl` | the title link, absolute |
| `companyName`, `companyUrl` | the company link, absolute |
| `description` | the summary; `descriptionComplete: false`; converted per `descriptionFormat` (plain text either way: the summary has no markup) |
| `location`, `locations` | the location text, or each tooltip entry of "N Locations", through `parseLocationList`: `locations` one per entry, `location` their merged view |
| `compensation` | `<min>[K]-<max>[K] Annually\|Hourly`: `K` multiplies by 1,000; `Annually` is `YEARLY`, `Hourly` `HOURLY`; currency USD; amounts as stated, except that pay whose amount does not fit its unit (an hourly maximum of 1,000 or more, a yearly minimum under 1,000: `36K-37K Hourly`, `50-55 Annually`) gives no compensation rather than a guess (code review, 2026-12-07). Any other text: none. |
| `skills` | Top Skills, trimmed, 1 to 60 chars, deduplicated case-insensitively keeping the first casing, without an entry equal to the title. `[]` is never sent: no Top Skills leaves `skills` unset. |
| `workFromHomeType`, `isRemote` | `Remote` to `Remote`; `Hybrid` to `Hybrid`; `In-Office` to `On Site`; `Remote or Hybrid` to `Hybrid or Remote`; `In-Office or Remote` leaves it unset. `isRemote: true` for every label containing `Remote`, else `false`. |
| `site` | `Site.BUILTIN` |

A card without a numeric id or a title is skipped.

In keyword mode a card is kept only when every word of the term appears as a whole word, case-insensitive, in its title or its summary. Measured over the captures: it drops 1 of 25 on `software-engineer` ("Cloud Software Developer") and 1 of 25 on `dev-engineering`'s `data-engineer` ("Python API/Data Developer"), and none on the other three pages. The plan said a title filter; title or summary keeps terms such as "software engineering internship", whose words a summary names and a title often does not (inferred). It is a guard, not the search: the server already searches.

### 4.5 Errors

A request that fails returns the jobs collected so far with `classifyScrapeError(err)` (a 500 is `fetch_error`, never an empty success). A page with no cards on page 1 is an empty board (no diagnostic).

### 4.6 Removed or deprecated

- Deleted: `randomSleep` and `BUILTIN_DELAY_MIN`/`MAX`; the `User-Agent`, `Origin`, `Referer` and JSON `Content-Type` in `BUILTIN_HEADERS` (it keeps `Accept: text/html`); `BUILTIN_LOCATIONS`; the HTML fallback path and its error swallowing; `parseHtmlCards`; `hashCode`; the unused `BUILTIN_API_URL`, `BUILTIN_PAGE_SIZE`.
- `@deprecated` (removal target 0.8.0): `extractFromNextData` and `processJob`, kept as static helpers no path calls (the page has no `__NEXT_DATA__`, measured), with `BuiltInJob`, `BuiltInPageData` and `BUILTIN_JOB_TYPES`.

*Amended 2026-12-08 by [Spec 10028](../10028-remove-dead-parsers/spec.md):* the deprecated helpers, their types, `builtin.types.ts` and `BUILTIN_JOB_TYPES` were removed in 0.8.0.

## 5. Non-goals

- Job-page fetches for the full description (a later opt-in spec). BuiltIn does not honour `descriptionDepth`.
- The `/jobs` page (all fields, 10 per page plus featured cards); list mode stays on software jobs.
- City filters (`new-york`, `denver` are allowed but unmeasured as filters).
- `datePosted`: the cards give only relative text.
- Assay's 3,453 old rows with hash ids (D1a, the Assay session's).

## 6. Tests

`packages/plugins/source-builtin/__tests__/builtin.service.spec.ts`, against the dated fixtures in `__tests__/fixtures/` (section 3, trimmed to the card list):

1. `search-software-engineer`: 25 jobs, `id` `builtin-<number>`, summary as `description` with `descriptionComplete: false`, a location on each, salary where shown, skills deduplicated (`Git, Git` gives one) and never the title.
2. `dev-engineering-p2`: an "N Locations" card gives each tooltip entry in `locations`.
3. Work mode: the five labels map as section 4.4; every label with `Remote` sets `isRemote: true`.
4. Every URL `builtInSearchUrl` emits for Assay's 54 terms (`__tests__/fixtures/assay-search-terms.2026-12-07.json`, copied from `assay/packages/triggers/src/map-job.ts` `SEARCH_TERMS` at Assay `d70a3a2`), for `c++`, `node.js` and `ux/ui`, for no term on pages 1 to 40, each with and without `remote`, passes `RobotsTxtCache` in `respect` against `robots.2026-12-07.txt` and has no `search` query parameter.
5. `BUILTIN_REFUSED_PATH_PATTERNS` refuses exactly the paths `RobotsTxtCache` refuses for those terms plus `other`, `travel`, `retail`, under every category.
6. `searchTerm: 'other'` sends no request and reports `robots_disallowed`.
7. A 500 reports `fetch_error`.
8. Paging: `resultsWanted` 30 requests 2 pages; a page that repeats the ids stops the loop; the time budget stops it.
9. Category: `data engineer` requests `/jobs/data-analytics/search/data-engineer`; `sales engineer` `/jobs/sales/search/sales-engineer`; `remote` adds `/remote`.

## 7. Records

Index row; log entries; the deviations row for the plugin (ADAPT); `source-builtin` leaves `pacing` and `noServiceSpec` in `plugin-rules-baseline.json`; no new environment variable.
