# Spec 10017 — Himalayas pay periods, jobstreet descriptions, Dribbble cards

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10017 |
| Status       | done |
| Area         | `@ever-jobs/source-himalayas`, `@ever-jobs/source-jobstreet`, `@ever-jobs/source-dribbble` |
| Last updated | 2026-12-07 |

Plan 8 Phase F ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); findings F7, F7b, F8 and F13 in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md); the `descriptionComplete` contract is [Spec 10015](../10015-description-complete/spec.md). Figures are labelled **read** (from code, with the place), **measured** (a request or a script over the captures), **inferred** or **guess**.

## 1. Problem

Three boards send Assay a wrong salary period or a cut description (F7b, F8).

- **Himalayas** sets `CompensationInterval.YEARLY` on every job (`himalayas.service.ts:117`, read). Its API sends the period in `salaryPeriod`; 11 of 60 sampled jobs were monthly, weekly or hourly (F7b, measured), and 2 of 20 today (section 3). A monthly BRL 12,000 job reaches Assay as BRL 12,000 a year.
- **jobstreet** picks `teaser` over `description` (`jobstreet.service.ts:134`, read), so a job that has both sends the snippet.
- **Dribbble** cuts the description at 500 characters (`dribbble.service.ts:135`, read).
- All three send a Chrome User-Agent (`himalayas.constants.ts:4`, `jobstreet.constants.ts:5`, `dribbble.service.ts:31-32`, read), which AGENTS.md §2.10 forbids, and none has a `*.service.spec.ts`, so each sits on the `noServiceSpec` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json` (read).

The plan's line references were re-checked on 2026-12-07 at `d3bee31bb`: none moved. `himalayas.service.ts:117`, `himalayas.constants.ts:4`, `jobstreet.service.ts:134`, `jobstreet.constants.ts:5` and `dribbble.service.ts:135` are as cited; at `dribbble.service.ts:31` the `'User-Agent'` key starts and its value is on `:32`.

## 2. Live requests (2026-12-08, 00:08 to 00:09 UTC; 2026-12-07 19:08 EST)

Eight requests, one at a time, User-Agent `Ever Jobs research`. Each URL after a robots.txt was checked first with Trommel's `RobotsTxtCache` in `respect` with the production identity (`EVER_JOBS_DEFAULT_USER_AGENT`), fed the robots.txt just fetched, as plan 8's Global constraints give it (measured):

| # | URL | Status | Bytes | Robots decision |
| --- | --- | --- | --- | --- |
| 1 | `https://himalayas.app/robots.txt` | 200 | 4,668 | |
| 2 | `https://www.jobstreet.com/robots.txt` | 403, Cloudflare challenge | 5,178 | |
| 3 | `https://dribbble.com/robots.txt` | 200 | 998 | |
| 4 | `https://himalayas.app/jobs/api?limit=20&offset=0` | 200 | 141,968 | allowed |
| 5 | `https://dribbble.com/jobs` | 200 | 247,912 | allowed |
| 6 | `https://dribbble.com/jobs/256418-Product-Design-Lead` | 200 | 134,895 | allowed |
| 7 | `https://www.jobstreet.com/api/chalice-search/v4/search?siteKey=MY-Main&pageSize=5&keywords=software%20engineer` | 403, `cf-mitigated: challenge` | 5,565 | allowed (robots.txt answered 403, which `RobotsTxtCache` treats as no robots.txt) |
| 8 | `https://my.jobstreet.com/robots.txt` | 403, Cloudflare challenge | 5,183 | |

Request 8 tested whether the plugin's host is merely stale (SEEK serves Malaysia from `my.jobstreet.com`); it is challenged too, so no further jobstreet request was sent. No request refused by `RobotsTxtCache` was sent. One URL the matcher refuses was checked without a request: Himalayas' search endpoint with a page, `/jobs/api/search?q=engineer&page=1`, falls under `Disallow: /jobs/*?page=` (measured), which bears on F7b's paging non-goal (section 5).

## 3. What the captures settle

### 3.1 Himalayas (request 4)

- Each job has `salaryPeriod`; on this page 18 are `annual`, 1 `hourly` (USD 8 to 20, Global App Testing) and 1 `monthly` (BRL 12,000, Remopt) (measured).
- `salaryPeriod` is `annual` also when `minSalary` and `maxSalary` are `null` (12 of 20, measured). `currency` is then `null` too.
- `minSalary` and `maxSalary` are a number or `null` together on every job (measured); `HimalayasJob` declares them `number` (read).
- `getCompensationInterval` (`@ever-jobs/models`) maps `annual` to `YEARLY` (its `ANNUAL` alias), `monthly`, `weekly`, `hourly` to their members, and returns `null` for an unknown word (read, `compensation-interval.enum.ts:21-28`).
- `description` is the posting's HTML, 1,322 to 20,976 characters (measured), matching F7's median of 4,106. No skills field (F7).

### 3.2 jobstreet (requests 2, 7, 8)

Every jobstreet request answered a Cloudflare managed challenge (`cf-mitigated: challenge`, measured), robots.txt included, on both `www.jobstreet.com` and `my.jobstreet.com`. So the capture could not show whether `description` equals the job page's text, and no job page was requested. Following the plan, `description` is marked `descriptionComplete: false`. Production fails too: its log shows 403 and `jobstreet: found 0 jobs` on 25 of 25 runs (measured, findings F25). Production's `respect` mode does not refuse jobstreet: a robots.txt that answers 403 counts as missing, so the challenge is the only barrier.

The plugin's `JobstreetJob` type and its array-or-object response handling (`jobstreet.service.ts:77-83`, read) were never checked against a live response in this fork. The jobstreet tests therefore build their input from that type, not from a capture, and say so; the challenge page is the one captured fixture.

### 3.3 Dribbble (requests 5, 6)

- `/jobs` is a server-rendered list of 40 cards (`li.job-list-item`) with no `__NEXT_DATA__` (measured). `extractFromNextData` finds nothing, so the code at `dribbble.service.ts:135` with the 500-character cut never runs (read, measured).
- The HTML fallback picks `li[class*="job"]`, then looks for the title in `h2 a, h3 a, a[class*="title"]`, else the first link's text. Today's title is `h4.job-board-job-title` and the first link (`a.job-link`) is empty, so every card is skipped and the plugin returns no jobs (measured by the new service spec on the old code).
- A card carries the company (`.job-board-job-company`), title, location (`.location-container`, twice: mobile and desktop), relative posting age and the link `/jobs/<n>-<slug>?source=index`; no description and no salary (measured, 40 of 40).
- The job page has a JSON-LD `JobPosting` whose `description` is the posting's full HTML (1,663 characters for job 256418, measured), with `datePosted`, `employmentType`, `hiringOrganization` and `jobLocation`.

So "keep the whole description" has no live effect on its own: the list never carries one. The plugin is fixed to read today's cards (title, company, location, link, id), with `description: null` and `descriptionComplete` unset; the 500 cut is removed on the `__NEXT_DATA__` path as the plan says, which is marked `@deprecated`. The full description needs a job-page fetch, which is a detail phase under plan 8's Global constraints (budget, time budget, cache), outside this spec (section 5).

## 4. Contract

### 4.1 Himalayas

- `HimalayasJob` gains `salaryPeriod?: string | null`; `minSalary`, `maxSalary` and `currency` become `number | null`, `number | null` and `string | null`.
- `compensation.interval`: `YEARLY` when `salaryPeriod` is absent or null; otherwise `getCompensationInterval(salaryPeriod)`, and unset (`null`) when that returns `null`, keeping the amounts and currency.
- Compensation is still built only when `minSalary` or `maxSalary` is a non-zero number; a null bound stays `null`.
- `descriptionComplete: true` when `description` is non-empty; unset otherwise.
- `skills` stays unset: `categories` are roles (F7, F9).
- `HIMALAYAS_HEADERS` keeps `Accept` and loses `User-Agent`, so `HttpClient` sends the honest identity.

### 4.2 jobstreet

- `description` is `raw.description`, else `raw.teaser`, else `null` (an empty string counts as absent).
- `descriptionComplete: false` when the description is non-empty, whichever field it came from (section 3.2); unset when null.
- `JOBSTREET_HEADERS` keeps `Accept` and `Content-Type` and loses `User-Agent`.

### 4.3 Dribbble

- Card parsing (the HTML path): `li.job-list-item`; title from `.job-board-job-title`; company from `.job-board-job-company`; location from the first `.location-container` in `.job-additional-details-container`; `jobUrl` from `a.job-link` (or the card's first link with an `href`) made absolute, without its query string; `id` `dribbble-<n>` from `/jobs/<n>-`, else the previous hash of the URL. `description` null and `descriptionComplete` unset. The old selectors stay as fallbacks.
- `processApiJob` (the `__NEXT_DATA__` path): `description` is the whole stripped text, no 500 cut, with `descriptionComplete: true` when non-empty. That `true` is the plan's choice for a path no live page reaches; it cannot be checked against a capture, unlike jobstreet's `false`. `extractFromNextData` and `processApiJob` are `@deprecated`, removal target 0.8.0, as BuiltIn's (Spec 10016). *Amended 2026-12-08 by [Spec 10028](../10028-remove-dead-parsers/spec.md):* both were removed in 0.8.0, with the test that fed them a made-up page; `scrape()` calls `parseHtml` directly.
- The Chrome `User-Agent` in `HEADERS` goes.

### 4.4 All three

`scrape()` keeps returning `new JobResponseDto(jobs, diagnostics)` with `classifyScrapeError(err)` on a failure. Each plugin's id leaves `noServiceSpec` in `plugin-rules-baseline.json`; none is on `pacing` or `noDiagnostic`.

## 5. Non-goals

- Himalayas offset paging and the ignored search term (F7b). The documented search endpoint pages with `page=`, which robots.txt refuses (section 2); a later spec chooses between the offset API and search without paging.
- Dribbble job-page fetches for the full description (section 3.3): a later spec on plan 8's detail pattern. The JSON-LD on the captured job page is its evidence.
- Dribbble `datePosted` (the cards give only relative text) and its `keyword` filter (not measured).
- jobstreet's Cloudflare challenge, its host (`www` against `my.jobstreet.com`) and its response shape (section 3.2).
- Workday's 50-detail cap and the other snippet-first plugins (F8): company sources reach Assay only through the full sync, which is off.
- Snagajob: refused on robots.txt in production (F13).

## 6. Tests

One `__tests__/<plugin>.service.spec.ts` per plugin, with a stub `HttpClient` (`createHttpClient` mocked as in `builtin.service.spec.ts`), each asserting `diagnostics.reason` on a failure:

1. Himalayas, against `jobs-api.offset-0.2026-12-08.json` (4 of the 20 jobs: annual with and without a salary, hourly, monthly): `annual`, `monthly`, `hourly` give `YEARLY`, `MONTHLY`, `HOURLY`; the same job with `weekly` gives `WEEKLY`; without `salaryPeriod` gives `YEARLY`; with `fortnightly` leaves `interval` null and keeps the amounts; null bounds give no compensation and a one-sided bound keeps the other `null`; every job has `descriptionComplete: true` and no `skills`; the request carries no browser User-Agent; each request URL passes `RobotsTxtCache` against `robots.2026-12-08.txt`; a 503 reports `fetch_error`.
2. jobstreet, with jobs built from `JobstreetJob` (section 3.2): `description` and `teaser` give the description with `descriptionComplete: false`; `teaser` alone gives it with `false`; neither gives `null` with the flag unset; a 403 whose body is `search-challenge.2026-12-08.html` reports `blocked`; a 503 reports `fetch_error`.
3. Dribbble, against `jobs.2026-12-08.html`: 40 jobs with title, company, location, `id` `dribbble-<n>`, `jobUrl` without a query, `description` null and no `descriptionComplete`; a `Remote` card sets `isRemote`; each job URL passes `RobotsTxtCache` against `robots.2026-12-08.txt`; `resultsWanted` bounds the result; a `__NEXT_DATA__` job (an inline object in the plugin's own reader's shape, as no live page serves one) with a 2,000-character description comes back whole with `descriptionComplete: true`; a 503 reports `fetch_error`.
`job-256418.2026-12-08.html` is evidence for a later detail-fetch spec, not test input.

A description of whitespace only sets no `descriptionComplete` in any of the three plugins (code review, 2026-12-07), since `normalizeJobPost` turns it into `null`.

## 7. Records

Index row; log entries; one deviations row per plugin (ADAPT) in the last commit; the three ids leave `noServiceSpec`; no new environment variable.
