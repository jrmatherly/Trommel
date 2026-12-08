# Spec 10018 — Dice: work mode, job type and full descriptions from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10018 |
| Status       | done |
| Area         | `@ever-jobs/source-dice` |
| Last updated | 2026-12-07 |

Plan 8 Phase A ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); findings F1, F1b, F17, F18, F19 and F23 and decisions D3 and D4 in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md); the `descriptionComplete` contract is [Spec 10015](../10015-description-complete/spec.md). Figures are labelled **read** (from code, with the place), **measured** (a request or a script over the captures), **inferred** or **guess**.

## 1. Problem

Dice sends Assay the search API's `summary` as each job's description: plain text cut at 500 characters, on 5,493 of 5,493 Dice jobs in Assay (F1, measured). The full posting is on the job page `https://www.dice.com/job-detail/<guid>`, in a JSON-LD `JobPosting`.

The plugin also has its own bugs (F1b, read at `965068b67`):

- `DiceApiJob` declares `formattedLocation`, `payRateRange` and `isRemote` (`dice.types.ts:6-28`), which the API does not return by default, and ignores `workplaceTypes`, which it returns when asked. So `isRemote` comes only from the word "remote" in the location, and `workFromHomeType` is never set.
- `jobType: [job.employmentType as JobType]` (`dice.service.ts:203`) puts Dice's text (`Full-time`, `Contract, Third Party`) into the enum unmapped.
- The fallback URL `https://www.dice.com/job-detail/${job.id}` (`dice.service.ts:154-155`) uses the 32-hex `id`; the page is keyed by `guid`.
- It sleeps 2 to 4 s between pages with `randomSleep` (`dice.service.ts:131,247`) and 5 s on the Playwright path (`this.delay(5000)`, `:282`, helper at `:387`), so `source-dice` is on the `pacing` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json`.
- `DICE_API_HEADERS` and `DICE_HEADERS` set a Chrome `User-Agent` (`dice.constants.ts:16-17,23-24`), which AGENTS.md §2.10 forbids.

The plan's line references were re-checked at `965068b67`: none moved.

## 2. Live requests (2026-12-08 00:59 to 01:00 UTC; 2026-12-07 19:59 to 20:00 EST)

Seven requests, one at a time, User-Agent `Ever Jobs research`, the plugin's own `x-api-key` on the search API, no cookies. Each URL was checked first with Trommel's `RobotsTxtCache` in `respect` with the production identity (`EVER_JOBS_DEFAULT_USER_AGENT`): `www.dice.com` URLs against the robots.txt of request 2, search API URLs as a host whose robots.txt answers 403 (measured by the first research round, `job-search-api.svc.dhigroupinc.com/robots.txt` answers `403 Missing Authentication Token`), which `RobotsTxtCache` treats as no robots.txt.

| # | URL | Status | Bytes | Robots decision |
| --- | --- | --- | --- | --- |
| 1 | `https://job-search-api.svc.dhigroupinc.com/v1/dice/jobs/search?q=software+engineer&page=1&pageSize=20&countryCode2=US&language=en` (the plugin's own request) | 200 | 29,262 | allowed |
| 2 | `https://www.dice.com/robots.txt` | 200 | 1,167 | |
| 3 | request 1 with `pageSize=100` and `fields=id\|…\|isRemote\|workplaceTypes`, the `\|` sent raw | 400, empty body, `x-cache: Error from cloudfront` | 0 | allowed |
| 4 | request 3 with each `\|` sent as `%7C`, as `URLSearchParams` sends it | 200 | 116,057 | allowed |
| 5 | `https://www.dice.com/job-detail/89a13bad-6d39-49be-84f7-287d814d1f17` | 200 | 257,132 | allowed |
| 6 | `https://www.dice.com/job-detail/069d7cdc-a7b5-4210-a5e2-dd0d8866f81d` | 200 | 227,848 | allowed |
| 7 | `https://www.dice.com/job-detail/a055a90a-5715-4ab1-81ef-9a6e94cb3084` | 200 | 234,480 | allowed |

The search API answered a plain term from this workstation (request 1), so F23's two 403s were the `OR` queries or a passing block, not a revoked key (inferred). Request 3 was refused by CloudFront for the raw `|`, before Dice saw it (measured: the 400 carries CloudFront's error header and no body); the plugin always encodes it. No challenge page was served, so the challenge fixture is `challenge.synthetic.html`, named as such (plan 8, Global constraints).

## 3. What the captures settle

### 3.1 `fields=` replaces the default set (request 4)

Without `fields=`, each job carries 21 fields (request 1, measured): `clientBrandId`, `companyLogoUrl`, `companyName`, `companyPageUrl`, `detailsPageUrl`, `easyApply`, `employerType`, `employmentType`, `firstActiveDate`, `guid`, `id`, `jobId`, `jobLocation`, `modifiedDate`, `postedDate`, `salary`, `score`, `summary`, `title`, `willingToSponsor`, `workFromHomeAvailability`. With `fields=` naming 15, each job carries exactly those 15 (measured): `score`, `easyApply` and the other unnamed defaults are gone. So `fields=` **replaces** the default set, and `DICE_SEARCH_FIELDS` names every field the mapper reads.

### 3.2 `workplaceTypes` literals (request 4, 100 jobs)

| `workplaceTypes` | `isRemote` | Jobs |
| --- | --- | --- |
| `["On-Site"]` | `false` | 85 |
| `["Hybrid"]` | `false` | 10 |
| `["Remote","On-Site"]` | `true` | 2 |
| `["On-Site","Hybrid"]` | `false` | 2 |
| absent | `false` | 1 |

The literals are `Remote`, `Hybrid` and `On-Site` (measured). `isRemote` is `true` exactly when `Remote` is in the list, on 100 of 100 (measured). No job had `["Remote"]` alone; the mapping test sets it on a captured job. `workFromHomeAvailability` is `"TRUE"` on one `["On-Site","Hybrid"]` job (measured), so it is not a work-mode flag and the plugin does not read it.

`employmentType` holds one or several comma-separated values: `Contract` 48, `Full-time` 38, `Third Party, Contract` 7, `Contract, Third Party` 4, and three other combinations of `Full-time`, `Contract` and `Third Party` (measured). `getJobTypeFromString` resolves only a single value and gives `null` for the 13 combined ones; `getJobTypesFromString` (`@ever-jobs/models`) gives `[CONTRACT]` for `Contract, Third Party` and `[FULL_TIME, CONTRACT]` for `Full-time, Contract` (measured), so the mapper uses it.

### 3.3 `guid` is the job page's id

On 120 of 120 jobs (requests 1 and 4) the last path segment of `detailsPageUrl` equals `guid`, and `detailsPageUrl` is `https://www.dice.com/job-detail/<guid>` (measured). `id` and `jobId` are the 32-hex id the plugin keys jobs on; jobs keep their ids `dice-<id>`.

### 3.4 The JSON-LD description is HTML

Each job page has one `<script type="application/ld+json" id="jobDetailStructuredData">` holding a `JobPosting` (measured, 3 of 3). Its `description` is HTML, with `<` written as the JSON escape `<`, which `JSON.parse` decodes; no HTML entity escaping (`&lt;`) of the markup (measured: 0 occurrences of `&lt;` in 3 descriptions). `&nbsp;` and `&amp;` appear as ordinary entities inside the HTML text. Lengths: 8,201, 4,857 and 6,153 characters, against the 500-character `summary` (measured). `parseJobPostingLd` returns it as is. The remote job's `jobLocationType` is `TELECOMMUTE`. The JSON-LD carries no skills (F1); D3 keeps Dice's `skills` empty.

### 3.5 robots.txt

`/job-detail/<guid>` is allowed (`Allow: /job-detail` outranks `Disallow: /job`; measured with `RobotsTxtCache`, requests 5 to 7). The HTML fallbacks' `https://www.dice.com/jobs?q=<term>&…` is refused (`Disallow: /jobs?q*`, measured with `RobotsTxtCache`); without a term it is allowed. Under production's `respect` a keyword fallback therefore ends `robots_disallowed` (inferred), which is a non-goal here (section 6).

## 4. Contract

### 4.1 Search mapping (Task A2)

- The search request sends `fields=` `DICE_SEARCH_FIELDS`: `id|jobId|guid|title|companyName|summary|detailsPageUrl|postedDate|modifiedDate|jobLocation|salary|employmentType|isRemote|workplaceTypes`.
- `DiceApiJob` drops `formattedLocation` and `payRateRange`, keeps `isRemote`, and gains `guid?: string` and `workplaceTypes?: string[]`.
- `mapDiceSearchJob(job: DiceApiJob): JobPostDto | null` (exported from `dice.service.ts`) replaces `processApiJob`; `null` when the job has no title.
  - `id` `dice-<id>` (else `jobId`, else a hash of the URL), unchanged.
  - `jobUrl` `detailsPageUrl` (made absolute), else `https://www.dice.com/job-detail/<guid>`.
  - `location` from `jobLocation.displayName`; `compensation` from `extractSalary(salary)`; `datePosted` `postedDate`, else `modifiedDate`.
  - Work mode from `workplaceTypes`: `["Remote"]` gives `workFromHomeType: 'Remote'`; `["Hybrid"]` gives `'Hybrid'`; `["On-Site"]` gives `'On Site'`; `Remote` and `Hybrid` alone together give `'Hybrid or Remote'`; any other list leaves it unset. `isRemote` is `true` when the list contains `Remote`. With no list, `isRemote` is the API's `isRemote`, else whether the location mentions remote (the old rule).
  - `jobType` is `getJobTypesFromString(employmentType)`, unset when it resolves nothing.
  - `description` is `summary` with `descriptionComplete: false` when non-empty; unset otherwise.
  - `skills: []` (D3).
- `@SourcePlugin({ crawl: DICE_CRAWL_POLICY })` with `DICE_CRAWL_POLICY = { maxConcurrentPerHost: 1, minIntervalMs: 1000 }`, applied per host (search API and `www.dice.com` each).
- Both `randomSleep` calls, `DICE_DELAY_MIN`/`DICE_DELAY_MAX`, the Playwright path's `this.delay(5000)` and its `delay` helper go. The Playwright path waits with `page.waitForSelector('[data-cy="search-card"], dhi-search-card, .search-card, a[data-id]', { timeout: timeoutMs }).catch(() => undefined)`, the selectors `parseHtml` reads.
- `DICE_API_HEADERS` and `DICE_HEADERS` lose `User-Agent`, so `HttpClient` sends the honest identity. `source-dice` leaves `pacing`; it is on no other list.

### 4.2 Detail phase (Task A3)

After the search API returns its jobs (the HTML fallbacks get none), `dice.detail.ts` enriches them:

1. **Cache.** One process-wide `BoundedTtlCache<{ descriptionHtml: string; truncated?: true }>`, at most `DICE_DETAIL_CACHE_MAX = 2000` entries for `DICE_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000`, keyed by `guid` (else the detail URL), clock `diceDetailRuntime.now`. It holds the JSON-LD description HTML cut at 50,000 characters. A cached detail applies to its job in every depth, `board` included, and costs no budget. `resetDiceDetailCache(): void` clears it for tests.
2. **Budget.** `diceDetailBudget(depth, env = process.env)`: `DICE_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 100 }`, unset or unknown meaning `detail-25` (Assay sends none); capped by `DICE_MAX_DETAIL_FETCHES` when it is a non-negative integer, else ignored with a warning. It counts network fetches, failed ones included.
3. **Order.** Uncached jobs with a detail URL, newest `datePosted` first; ties keep the API's order; jobs without a date come last, in the API's order.
4. **Fetches.** Sequential (`for … await`), `GET` the detail URL with `Accept: text/html` and `responseType: 'text'`, through a client that pins redirects to `dice.com` and its subdomains (`allowedRedirectHosts`, as Wellfound's); no sleep and no retry in the plugin (the crawl policy paces and retries). Before each fetch, the phase stops when the budget is spent, when `diceDetailRuntime.now()` has reached the start plus `DICE_DETAIL_TIME_BUDGET_MS = 45_000`, or when `getScrapeContext()?.signal` is aborted; it also stops at the host's first refusal (§4.3). Each fetch also carries `diceDetailRuntime.budgetSignal(45_000)` (`AbortSignal.timeout`), so `HttpClient` cancels a fetch still queued, backing off or in flight when the time budget ends; without it a slow page started near 45 s, with its 60 s request timeout and retries, could carry Dice past the fan-out deadline and lose every list job (code review, 2026-12-07). Jobs not reached keep their list data. *Amended by [Spec 10024](../10024-detail-phase-deadline/spec.md) (Q-158 B):* 45 s is an upper bound; the time budget is `detailTimeBudgetMs(45_000, undefined, diceDetailRuntime.now())`, the smaller of 45 s and the search deadline (`ScrapeContext.deadlineAt`) minus 5 s, floored at 0, and the same value goes to `budgetSignal`. A budget of 0 fetches nothing; cached details still apply.
5. **Parse.** `parseDiceDetail(html): { descriptionHtml: string; truncated?: true } | null`: the first `JobPosting` from `parseJobPostingLd` whose `description` is not blank; `null` otherwise (a challenge, a login wall, an empty description).
6. **Apply.** The job's `description` becomes the HTML converted per `descriptionFormat` (Markdown by `markdownConverter`, plain text by `htmlToPlainText`, HTML as is) with `descriptionComplete: true` (`false` when the cap cut it, §4.3), and `emails` is read from it, as Wellfound and SimplifyJobs do. Jobs without a detail keep `summary` and `false`.
7. **Failures.** A refusal ends the phase and a page without a JSON-LD description counts as `blocked` or `unknown`, per §4.3. Any other fetch that throws keeps the job's list data and counts as `classifyScrapeError(err).reason`, except a 404 or 410 (the job was taken down after the search), which keeps the summary and is not a failure, and a fetch cut off by the time budget or the abort signal, which ends the phase. With any failure the scrape returns `new ScrapeDiagnostics(<first failure's reason>, '<n> of <m> detail fetches failed: <first error>')` with its jobs, which the fan-out reports as `partial`. Stopping on the budget, the time budget or the abort signal is not a failure.

### 4.3 Refusal and truncation rules

The same four rules in Specs 10018, 10019 and 10020 and in plan 8's Global constraints, so Phase E (JobsByLevel) inherits them (cross-cutting review, 2026-12-07):

- **A refused list request stops the job pages.** Whether a list or feed request was refused is read by `isRefusalDiagnostics` (`@ever-jobs/models`), never by a hand-written list of reasons: a plain 429 classifies as `fetch_error` with `429` in its detail, which a reason check lets through. After such a refusal no job page is fetched; cached details still apply.
- **The first refused job page ends the phase.** A job-page fetch that throws a refusal, as `refusalFromScrapeError(err)` reads it (401, 403, 407, a 429 or rate-limit text, a challenge, a crawl-policy `rate_limited` or robots refusal), counts as one failure with that diagnostic (`blocked`, `fetch_error` for a 429, or the crawl policy's own reason) and ends the phase. It is checked before the 404/410 and generic handling. The rest of the budget is not spent on a host that said stop.
- **A page without a JSON-LD description is not automatically `blocked`.** A 200 page that parses to `null` is a failure and is not cached. When the plugin's challenge check flags it (Cloudflare's markers), it counts as `blocked` and ends the phase; otherwise it counts as `unknown` and the phase goes on. The JSON-LD decides whether there is a detail; the challenge check only labels a page that already failed to parse. Reason: the fan-out reads `blocked` as a refusal and stops a multi-location search's remaining locations.
- **A description cut at the cap is not complete.** When the 50,000-character cap (`*_DETAIL_HTML_MAX`) cut the description HTML, the job gets the cut text with `descriptionComplete: false`, and the cached detail carries `truncated: true`.

Here: the search API (`job-search-api.svc.dhigroupinc.com`) is a different host from the job pages (`www.dice.com`), so a failed search-API request does not stop the job pages. A failure on page 1 leaves no jobs (the HTML fallbacks run, without a detail phase); a later page's failure keeps the jobs read so far and still fetches their pages. The challenge check is `looksLikeDiceChallenge` (`_cf_chl_opt`, a `Just a moment` or `Attention Required` title), as SimplifyJobs'; not `/cdn-cgi/challenge-platform/`, which Cloudflare loads on ordinary pages (findings F29).

### 4.4 Arithmetic

- **Per scrape.** At one request a second, 25 detail pages take at least 24 s plus response time; the 45 s time budget holds them well inside the 120 s default fan-out deadline (`apps/api/src/config/search-config.ts:11`) and production's 300 s. `detail-all`'s 100 is a ceiling the time budget reaches first (about 40 pages). Two concurrent Dice scrapes share the host's one slot, so each gets about half.
- **Per day.** Assay runs 96 keyword searches a day without `descriptionDepth`, so at most 96 × 25 = 2,400 detail requests a day to `www.dice.com`, about 0.6 GB at 230 to 260 KB a page (measured, requests 5 to 7); fewer as the cache serves jobs seen in earlier runs within 7 days and the process's lifetime (F19: six restarts in 37 hours on 2026-12-05/06).
- **Memory.** 2,000 entries of at most 50,000 characters is at most about 200 MB with two-byte strings; captured descriptions are 5,000 to 8,200 characters, about 30 MB for a full cache (inferred).

### 4.5 Stability

A process cache does not keep a description stable across restarts (F19); Assay's guard does (plan 8 Phase H item 1, D4). Until it is deployed, a Dice job fetched in one run and not in the next flips between the full text and the summary in Assay (F18). Plan 8's Order keeps this spec out of a deployed Trommel until then (0.7.0).

## 5. Data shapes

```ts
// dice.types.ts
export interface DiceApiJob {
  id: string; jobId?: string; guid?: string; title: string; companyName?: string;
  summary?: string; detailsPageUrl?: string; postedDate?: string; modifiedDate?: string;
  jobLocation?: { displayName?: string; latitude?: number; longitude?: number };
  salary?: string; employmentType?: string; isRemote?: boolean; workplaceTypes?: string[];
}

// dice.detail.ts
export interface DiceDetail { descriptionHtml: string; truncated?: true }
export const diceDetailRuntime: { now: () => number };
export function parseDiceDetail(html: string): DiceDetail | null;
export function diceDetailBudget(depth: string | undefined, env?: NodeJS.ProcessEnv): number;
export function resetDiceDetailCache(): void;
```

## 6. Non-goals

- Dice's `skills` array (D3, F17): `skills` stays `[]`.
- Details for jobs from the HTML fallbacks, and the fallbacks' robots-refused `/jobs?q=` URLs (section 3.5). The `/jobs/q-<term>-jobs` pages are robots-allowed (F17's round) and would be a later spec's route.
- `validThrough`, `baseSalary` and the JSON-LD `employmentType` (section 3.4): the search API's values stay.
- A cache shared across processes or restarts (F19).

## 7. Tests

`__tests__/dice.mapping.spec.ts` (Task A2), against `search-fields.2026-12-07.json` and `search-default.2026-12-07.json`: the work-mode table of section 4.1 (`["Remote"]` set on a captured job), `isRemote` with and without a list, `Full-time` to `[FULL_TIME]` and `Contract, Third Party` to `[CONTRACT]`, `summary` with `descriptionComplete: false`, `skills: []`, `jobUrl`, and that the search URL's `fields` names every field `mapDiceSearchJob` reads and passes `RobotsTxtCache`.

`__tests__/dice.detail.spec.ts` (Task A3): `detail-89a13bad.2026-12-07.html` gives `descriptionHtml` over 6,000 characters starting with the posting's HTML; `challenge.synthetic.html` and the same page with an empty or blank description give `null`; each detail URL passes `RobotsTxtCache` against `robots.2026-12-07.txt`; `diceDetailBudget` for each depth and `DICE_MAX_DETAIL_FETCHES` values.

`__tests__/dice.service.spec.ts` (Task A3), with a stub `HttpClient` and `resetDiceDetailCache()` before each test: 30 jobs with `descriptionDepth` unset fetch 25 details, one at a time, marking those `descriptionComplete: true` and the other 5 `false`; mixed `datePosted` fetches the 25 newest, undated last; `board` fetches none and applies a cached detail with `true`; `DICE_MAX_DETAIL_FETCHES=3` caps at 3; a second scrape fetches none of the cached 25 and up to 25 others; a stub that advances `diceDetailRuntime.now` by 10 s per detail stops at the time budget with every list job returned; an aborted signal stops the phase; a 503 detail keeps the summary and reports `fetch_error`; a challenge detail reports `blocked` and is not cached; the existing 503-on-every-surface test still reports `fetch_error`.

## 8. Records

Index row; log entries; `DICE_MAX_DETAIL_FETCHES` in `.env.example`; a deviations row (ADAPT); `source-dice` leaves `pacing`; `docs/API_CHANGELOG.md`'s 2026-12-07 entry and the `descriptionDepth` description in `packages/models/src/dtos/scraper-input.dto.ts` name Dice, unset meaning `detail-25`, with Spec 10015's deviations row kept consistent.
