# Spec 10027 — fourdayweek reads the robots-allowed v2 API

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10027 |
| Status       | done |
| Area         | `packages/plugins/source-4dayweek/` |
| Last updated | 2026-12-08 |

Plan 9 Phase 6 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)), decision E7; resolves [Q-156](../../../docs/questions.md) as option A; closes F22 of [plan 8's findings](../../../docs/plans/2026-12-07-description-skills-findings.md). Line references are **read** at `1b065ee75`.

## 1. Problem

`source-4dayweek` calls `https://4dayweek.io/api/jobs` (`src/fourdayweek.constants.ts:1`). The site's robots.txt has `Disallow: /api/` with `Allow: /api/v1`, `/api/v2` and `/api/mcp`, so under `robotsTxt: respect` production refuses the plugin on every search (`docs/CRAWL_POLICY.md`, refused list, 2026-12-07 log). It also:

- sends a Chrome User-Agent (`src/fourdayweek.constants.ts:4-5`), which AGENTS.md §2.10 forbids without an opt-in;
- downloads the whole list and filters titles client-side (`src/fourdayweek.service.ts:63-69`);
- reads a response shape (`company` as a string, `tags`, `is_remote`, `published_at`) that the v2 API does not send;
- has no service spec (`scripts/__tests__/fixtures/plugin-rules-baseline.json`, `noServiceSpec`).

The site invites API use: its `llms.txt` describes "structured access to the live listings, free and without authentication… Prefer these over scraping", 60 requests a minute per IP on the REST API, a link-back requested. `openapi.yaml` (OpenAPI 3.1) recommends v2.

## 2. Evidence (measured 2026-12-08, User-Agent `Ever Jobs research`, one request at a time)

| # | Request | Status | Kept as |
| --- | --- | --- | --- |
| 1 | `GET https://4dayweek.io/robots.txt` (plan 9 research) | 200 | `__tests__/fixtures/robots.2026-12-08.txt` (whole file) |
| 2 | `GET /llms.txt` (research) | 200 | quoted above |
| 3 | `GET /openapi.yaml` (research) | 200 | read; §3 cites it |
| 4 | `GET /api/v2/jobs?q=engineer&limit=5` (research) | 200, `x-ratelimit-limit: 60` | `v2-jobs.q-engineer.2026-12-08.json` (trimmed to 2 jobs) |
| 5 | `GET /api/v2/jobs?work_arrangement=remote&sort=salary&limit=3` (research) | 200 | `v2-jobs.remote-salary.2026-12-08.json` (trimmed to 2 jobs) |
| 6 | `GET /job/senior-devops-engineer-at-bloomreach-96a2d361` (this spec, 06:23 UTC) | 200 | `job-page.bloomreach.jsonld.2026-12-08.json` (the page's JSON-LD `JobPosting`, its `description` removed) |

Under `RobotsTxtCache` in `respect` mode with the default identity, the captured robots.txt refuses `/api/jobs` and `/api/jobs?page=1` and allows `/api/v2/jobs` and `/api/v2/jobs?page=2`.

**Salary unit (settled by request 6).** `openapi.yaml` says response `salary_min` and `salary_max` are "in smallest currency unit (e.g. cents for USD). 8000000 = $80,000"; the query filters take whole units. The Bloomreach job's v2 values are `salary_min: 130000000`, `salary_max: 163000000`, `EUR`, `year`. Its job page renders "€1.3M – €1.6M" and its JSON-LD `baseSalary` reads `minValue: 1300000`, `maxValue: 1630000`, `unitText: YEAR`. So the response is in hundredths of the currency unit, as documented; the large figure is the employer's own text ("1 300 000 - 1 630 000 EUR"), not a unit error. Trommel divides by 100. (The role is in the Czech Republic, so the employer's figure is probably CZK labelled EUR; the plugin sends what the site says, and the test pins the unit, not the plausibility of the amount.)

**Description.** The v2 `description` is Markdown and is the posting's full text: the Bloomreach job's v2 description (11,342 characters) is the job page's JSON-LD HTML description (12,549 characters) as Markdown, same first and last sentences.

**Shape (read from captures).** `{ data, page, limit, total, has_more }`; each job has `id` (UUID), `slug`, `title`, `url` (the 4dayweek.io job page), `description`, `category`, `level`, `schedule_type`, `work_arrangement` (`remote`, `hybrid`, `onsite`), `locations[]` (`city`, `state`, `country`, `continent`, `latitude`, `longitude`, `work_arrangement`, `is_primary`), `skills[]`, `stack[]`, `tools[]` (each `{ name, slug }`, any may be absent), `posted_at` (ISO), `company { name, logo_url, website, … }`, and, when known, `salary_min`, `salary_max`, `salary_currency`, `salary_period` (`year`, `month`, `hour`). `q` is full-text search (a "Quality Supervisor" matched `engineer`).

## 3. Contract

### 3.1 Requests

- `GET https://4dayweek.io/api/v2/jobs` with params `page` (from 1), `limit = min(resultsWanted, 100)` (the same on every page, so pages do not overlap), and `q = searchTerm` when the search has one (trimmed, non-empty). No other filter.
- Pages are read one after another until `resultsWanted` jobs are mapped, a page returns no jobs, `has_more` is not `true`, a page adds no new job id, `FOURDAYWEEK_MAX_PAGES` (50) pages have been read, or a request fails (review: an API that ignored `page` would otherwise loop the scrape).
- Headers: `Accept: application/json` only. No `User-Agent` header: the client's honest identity applies.
- `@SourcePlugin({ crawl: { maxConcurrentPerHost: 1, minIntervalMs: 1000 } })`: one request a second, inside the site's 60 a minute. No sleep or retry in the plugin; `HttpClient` retries a 429 or 503 per the crawl policy and honours `Retry-After`.
- Every URL requested passes `RobotsTxtCache` under `respect` with the captured robots.txt.

### 3.2 Mapping (per v2 job)

| `JobPostDto` | From |
| --- | --- |
| `id` | `4dayweek-<id>` (the UUID) |
| `title`, `jobUrl` | `title`, `url`; a job missing either is skipped |
| `companyName`, `companyLogo`, `companyUrl` | `company.name`, `company.logo_url`, `company.website` |
| `locations` | each `locations[]` entry with a city, state or country, as `LocationDto { city, state, country }` |
| `location` | the entry with `is_primary`, else the first; absent when none |
| `isRemote` | `work_arrangement === 'remote'` |
| `workFromHomeType` | `Remote`, `Hybrid` or `On Site` for `remote`, `hybrid`, `onsite`; absent otherwise |
| `skills` | the `name`s of `skills`, `stack` and `tools`, in that order, trimmed, de-duplicated case-insensitively (first spelling kept); `null` when none |
| `description` | the Markdown as sent under `markdown` (the default) and `html` (no Markdown-to-HTML converter exists; unchanged from today, which passed text through); `markdownToPlainText` under `plain` |
| `descriptionComplete` | `true` when the description is non-empty; unset otherwise |
| `emails` | `extractEmails(description)` |
| `datePosted` | `toDateOnly(posted_at)`; `null` when absent or unreadable |
| `compensation` | `salary_min / 100`, `salary_max / 100` (a missing or zero bound is `null`), `currency: salary_currency` (`USD` when absent), `interval: getCompensationInterval(salary_period)` (`yearly` when absent, `null` for an unknown period with the amounts kept, as Himalayas, Spec 10017); `null` when both bounds are missing |
| `site` | `fourdayweek` |

### 3.3 Results and errors

- At most `resultsWanted` jobs (default 25, as today); a job id seen on an earlier page is skipped.
- A failed request ends the loop and returns the jobs mapped so far with `classifyScrapeError(err)`: a plain HTTP 429 is `fetch_error`, the crawl policy's own hold-back (`HostCoolingDownError`, `CrawlQueueTimeoutError`) is `rate_limited`, a 503 is `fetch_error`, a robots refusal is `robots_disallowed`.
- A 200 whose body has no `data` array is `unknown` with detail `unexpected response shape`, not an empty board.
- A job that fails to map is skipped with a warning; the others are kept.

### 3.4 Ids

The id format changes from `4dayweek-<legacy id>` to `4dayweek-<UUID>`. The old ids cannot be kept: the legacy endpoint is the refused one, and v2 sends only the UUID and a slug. Assay keys a job on `id` (`assay/packages/triggers/src/map-job.ts:22`, `externalId: dto.id`), so a row it stored before the refusal does not match a new one and ages out under its stale cleanup rule. Production has refused the plugin on every search since robots.txt `respect` (the 2026-12-07 log), so there is nothing recent to match.

## 4. Non-goals

- `offset`, `category`, `level`, `schedule_type` or `country` filters; `jobType` from `contract_type`; the MCP endpoint `/api/mcp`.
- A Markdown-to-HTML converter for `descriptionFormat: html`.
- Retiring the plugin (E7 keeps it).

## 5. Test plan

`packages/plugins/source-4dayweek/__tests__/fourdayweek.service.spec.ts`, with `createHttpClient` mocked and the captures as fixtures; written first and shown failing on `1b065ee75` plus the spec commits.

1. The request: URL `https://4dayweek.io/api/v2/jobs`, params `{ page: 1, limit, q }`; `limit` capped at 100; no `q` without a search term; no `User-Agent` header set.
2. Every requested URL (two pages) passes `RobotsTxtCache` `respect` with the captured robots.txt; the legacy `/api/jobs` URL does not.
3. The crawl metadata declares one request a second, one at a time.
4. Mapping of the captured jobs: id, title, url, company, locations and the primary location, `isRemote` and `workFromHomeType` for `remote`, `hybrid` and `onsite`, skills from all three lists de-duplicated, Markdown description with `descriptionComplete: true`, `datePosted`.
5. Compensation in cents: the Bloomreach job equals the job page's JSON-LD `baseSalary` (1,300,000 to 1,630,000 EUR, yearly); the USD job; an unknown period keeps the amounts with interval `null`; no salary gives `null`.
6. `descriptionFormat: plain` strips Markdown.
7. Paging: `has_more: true` reads page 2 with the same `limit`, stops at `resultsWanted`, and skips a repeated id; `has_more: false` stops after page 1.
8. Failures: a 429 (`Request failed with status code 429`, `response.status` 429) is `fetch_error`; a `HostCoolingDownError` is `rate_limited`; a 503 is `fetch_error`; a failure on page 2 keeps page 1's jobs; a body without `data` is `unknown`.

`__tests__/fourdayweek.e2e-spec.ts` (live, `EVER_JOBS_E2E=1` only) is updated to the v2 shape (UUID ids, `descriptionComplete`).

Checks: the type check, `npm run test:scripts` (the plugin leaves `noServiceSpec`), `npm run lint:docs`, the plugin's suite. `apps/api` and `@ever-jobs/common` are not touched, so `npm run test:core` is not required.
