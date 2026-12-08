# Spec 10019 — Wellfound: full descriptions from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10019 |
| Status       | done |
| Area         | `@ever-jobs/source-wellfound` |
| Last updated | 2026-12-07 |

Plan 8 Phase C ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); findings F4, F18 and F19 and decision D4 in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md); the `descriptionComplete` contract is [Spec 10015](../10015-description-complete/spec.md); the pattern copied is Dice's, [Spec 10018](../10018-dice-detail-description/spec.md). Figures are labelled **read** (from code, with the place), **measured** (a request or a script over the captures), **inferred** or **guess**.

## 1. Problem

Wellfound sends Assay no description: 2,955 of 2,955 Wellfound jobs in Assay have none (F4, measured). The plugin reads `listing.description`, then `descriptionSnippet` (`descriptionFor`, `wellfound.parser.ts:785`), and the site's list data carries neither any more. The full posting is on each job page `https://wellfound.com/jobs/{id}-{slug}`, in a JSON-LD `JobPosting`.

The plugin also has two problems of its own (read at `0263b5cca`):

- It sleeps 3 to 7 s between list pages with `randomSleep(WELLFOUND_DELAY_MIN, WELLFOUND_DELAY_MAX)` (`wellfound.service.ts:225`), so `source-wellfound` is on the `pacing` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json`. It declares no `crawl:` policy (`wellfound.service.ts:101-109`); `minRequestIntervalMs: WELLFOUND_DELAY_MIN` (`:108`) spaces only a multi-location search's calls to the source, not requests.
- Its fixtures `role-location.p1.json`, `role-remote.p2.json` and `jobs-feed.json` (last touched 2026-09-25, `e2518c770`) are invented payloads (`__tests__/fixtures/builders.ts:1-5`: "every company, id and text is invented"; `buildId: "synthetic-build"`), and they carry `description` and `descriptionSnippet`, which the site no longer serves. The parser's tests pass against a shape the site dropped.

The plan's line references were re-checked at `0263b5cca`: none moved (`wellfound.service.ts:108,225`; `wellfound.parser.ts:283,869`).

## 2. Live requests (2026-12-08 01:19 to 01:20 UTC; 2026-12-07 20:19 to 20:20 EST)

Seven requests, one at a time, at least 3.5 s apart, User-Agent `Ever Jobs research`, no cookies. Each URL after the first was checked before it was sent with Trommel's `RobotsTxtCache` in `respect` with the production identity (`EVER_JOBS_DEFAULT_USER_AGENT`) against the robots.txt of request 1.

| # | URL | Status | Bytes | Robots decision |
| --- | --- | --- | --- | --- |
| 1 | `https://wellfound.com/robots.txt` | 200 | 1,024 | |
| 2 | `https://wellfound.com/jobs` (the feed; Assay's list mode and every route's fallback) | 200 | 253,665 | allowed |
| 3 | `https://wellfound.com/role/l/software-engineer/san-francisco` (a role and location landing page) | 200 | 459,750 | allowed |
| 4 | `https://wellfound.com/role/r/software-engineer?page=2` (a remote landing page, page 2) | 200 | 392,607 | allowed |
| 5 | `https://wellfound.com/jobs/5243570-business-development-representative-austin-tx` | 200 | 91,289 | allowed |
| 6 | `https://wellfound.com/jobs/3429086-staff-software-engineer` | 200 | 64,072 | allowed |
| 7 | `https://wellfound.com/jobs/5243535-supply-chain-demand-planning-manager` | 200 | 80,351 | allowed |

Requests 5 to 7 are the first three listings of request 2. Every response came from Cloudflare (`server: cloudflare`) without `cf-mitigated` and without a challenge (measured: `looksLikeWellfoundChallenge` is false on all seven), so the challenge fixture stays `interstitial.synthetic.html`, named as such (plan 8, Global constraints).

## 3. What the captures settle

### 3.1 The list data has no description

| Page | Listing type | Listings | With `description` or `descriptionSnippet` | With `primaryRoleTitle` |
| --- | --- | --- | --- | --- |
| `/jobs` | `JobListing` | 47 | 0 | 0 (it has `primaryRole: { slug }`) |
| `/role/l/software-engineer/san-francisco` | `JobListingSearchResult` | 44 | 0 | 44 |
| `/role/r/software-engineer?page=2` | `JobListingSearchResult` | 38 | 0 | 38 |

Measured with the plugin's own `collectListings` and `mapListing`. The feed's `JobListing` keys are `acceptedRemoteLocationNames`, `compensation`, `id`, `liveStartAt`, `locationNames`, `primaryRole`, `remote`, `remoteConfig`, `slug`, `startup`, `title`: no `jobType`, so `jobType` and `department` are null on the feed route and an `input.jobType` filter there drops every listing (existing behaviour, a non-goal). The landing pages' `JobListingSearchResult` add `jobType`, `primaryRoleTitle`, `yearsExperienceMin`/`Max`, `atsSource`, `autoPosted`, `isBookmarked`. Every listing carries `liveStartAt`, so every job has a `datePosted`. The connections declare 20 pages (991 jobs) for the role and location page and 57 pages (2,182 jobs) for the remote page.

So the round-1 finding holds: 0 of 47 feed listings and 0 of 82 landing listings carry a description (F4 said 0 of 51 and 0 of 46).

### 3.2 The job page's JSON-LD description is HTML

Each job page has exactly one `<script type="application/ld+json">` holding a `JobPosting`, and no `__NEXT_DATA__` (measured, 3 of 3). Its `description` is HTML (`<p>`, `<strong>`, `<h3>`, `<a>`), with no entity-escaped markup (0 occurrences of `&lt;`). Lengths: 6,781, 3,558 and 10,847 characters (measured, requests 5 to 7). The other keys are `title`, `identifier`, `employmentType`, `hiringOrganization`, `image`, `industry`, `directApply`, `datePosted`, `jobLocation`, `baseSalary`, and on two pages `jobLocationType` and `applicantLocationRequirements`, on one `experienceRequirements`. No `skills`, `qualifications` or `occupationalCategory` (measured), so `skills` stays null and Assay extracts skills from the description (F9). `parseJobPostingLd` (`@ever-jobs/common`) returns the description as served.

### 3.3 robots.txt

`User-agent: *` disallows `/_jobs/`, `/jobs/applications`, `/jobs/signup`, `/search`, `/cdn-cgi/`, query strings with `jobId`, `jobSlug`, `role`, `preview`, `inFrame` or `after_sign_in`, and a few account paths; there is no `Crawl-delay` and no group for Trommel's product token (measured). `/jobs/{id}-{slug}` with no query string is allowed, and so are `/jobs`, `/role/…` and `/location/…` pages with `?page=N` (measured with `RobotsTxtCache`, requests 2 to 7). The detail URL is built without a query string.

### 3.4 Request arithmetic

- **Per scrape.** At `WELLFOUND_CRAWL_POLICY`'s one request every 3 s per host, the 45 s detail time budget reaches about 15 job pages, not 25: a budget of 25 is a ceiling (plan 8, Global constraints). `detail-all` is also 25, since more is unreachable in 45 s. The list phase before it reads at most `WELLFOUND_MAX_PAGES` = 10 pages, at least 27 s at 3 s; with the detail phase, a scrape stays under about 75 s plus response time, inside the 120 s default fan-out deadline (`apps/api/src/config/search-config.ts:11`) and production's 300 s (inferred). Two concurrent Wellfound scrapes share the host's one slot, so each reaches about 7 job pages.
- **Per day.** Assay runs 96 keyword searches a day without `descriptionDepth`. The upper bound is 96 × 25 = 2,400 job-page requests a day to `wellfound.com`; at 3 s pacing the reachable figure is about 96 × 15 = 1,440, about 115 MB at 64 to 91 KB a page (measured, requests 5 to 7). Fewer in practice: the cache serves jobs seen within 7 days in the same process (F19: six restarts in 37 hours on 2026-12-05/06), and Wellfound jobs are first seen at a median age of 44 days (F19), so most of a run's newest jobs repeat from the previous runs.
- **Several locations.** The fan-out runs a search's locations one after another under one deadline, and each location now spends up to 45 s on job pages, so a third location can be cut at the default 120 s deadline and lose its list jobs too. Dice shares this. Assay sends one `location`, so it is not affected; Q-158 holds the follow-up, fixed by [Spec 10024](../10024-detail-phase-deadline/spec.md) (each detail phase ends 5 s before the search deadline).
- **Memory.** 2,000 entries of at most 50,000 characters is at most about 200 MB with two-byte strings; captured descriptions are 3,500 to 10,900 characters, about 30 MB for a full cache (inferred).

## 4. Contract

### 4.1 Pacing

- `WELLFOUND_MIN_INTERVAL_MS = 3000` replaces `WELLFOUND_DELAY_MIN`, and stays the `minRequestIntervalMs` at `wellfound.service.ts:108`. `WELLFOUND_DELAY_MAX` and the `randomSleep` call go.
- `WELLFOUND_CRAWL_POLICY: PluginCrawlPolicy = { maxConcurrentPerHost: 1, minIntervalMs: WELLFOUND_MIN_INTERVAL_MS }`, declared as `crawl:` in `@SourcePlugin`. It paces the list pages and the job pages alike.
- `source-wellfound` leaves `pacing`; it is on no other list.

### 4.2 Detail phase

After `collectRoute` picks its jobs, `wellfound.detail.ts` enriches them, as `dice.detail.ts` does (Spec 10018 §4.2):

1. **Cache.** One process-wide `BoundedTtlCache<{ descriptionHtml: string; truncated?: true }>`, at most `WELLFOUND_DETAIL_CACHE_MAX = 2000` entries for `WELLFOUND_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000`, keyed by the listing id, clock `wellfoundDetailRuntime.now`. It holds the JSON-LD description HTML cut at `WELLFOUND_DETAIL_HTML_MAX = 50_000` characters. A cached detail applies to its job in every depth, `board` included, and costs no budget. `resetWellfoundDetailCache(): void` clears it for tests.
2. **Budget.** `wellfoundDetailBudget(depth, env = process.env)`: `WELLFOUND_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 25 }`, unset or unknown meaning `detail-25` (Assay sends none); capped by `WELLFOUND_MAX_DETAIL_FETCHES` when it is a non-negative integer, else ignored with a warning. It counts network fetches, failed ones included.
3. **Order.** Uncached jobs, newest `datePosted` first; ties keep the board's order; jobs without a date come last, in the board's order.
4. **URL.** `https://wellfound.com/jobs/{id}-{slug}` (`jobUrlFor` in its default `id-slug` style), whatever `WELLFOUND_JOB_URL_STYLE` sets for `jobUrl`: the `slug` style's `/jobs/{slug}` is not the listing's address. A listing without a slug gets `/jobs/{id}`.
5. **Fetches.** Over HTTP in both `WELLFOUND_FETCH_MODE`s, through the scrape's `HttpClient` (created for the details in `browser` mode), so the crawl policy's limiter and robots.txt check apply. Sequential (`for … await`); no sleep and no retry in the plugin. Before each fetch, the phase stops when the budget is spent, when `wellfoundDetailRuntime.now()` has reached the start plus `WELLFOUND_DETAIL_TIME_BUDGET_MS = 45_000`, or when `getScrapeContext()?.signal` is aborted; it also stops at the host's first refusal (§4.3). Each fetch also carries `wellfoundDetailRuntime.budgetSignal(45_000)` (`AbortSignal.timeout` by default), so `HttpClient` cancels a fetch still queued, backing off or in flight when the time budget ends. Jobs not reached keep their list data. *Amended by [Spec 10024](../10024-detail-phase-deadline/spec.md) (Q-158 B):* 45 s is an upper bound; the time budget is `detailTimeBudgetMs(45_000, undefined, wellfoundDetailRuntime.now())`, the smaller of 45 s and the search deadline (`ScrapeContext.deadlineAt`) minus 5 s, floored at 0, and the same value goes to `budgetSignal`. A budget of 0 fetches nothing; cached details still apply.
6. **Parse.** `parseWellfoundDetail(html): { descriptionHtml: string; truncated?: true } | null`: the first `JobPosting` from `parseJobPostingLd` whose `description` is not blank; `null` when none is (a challenge, a login wall, an empty description). The JSON-LD decides, not challenge phrases, which a real posting may contain (code review, 2026-12-07: the earlier `looksLikeWellfoundChallenge` check first would have dropped such a posting and refetched it every run). The challenge check runs only on a page that parsed to `null`, to label it (§4.3).
7. **Apply.** The job's `description` becomes the HTML converted per `descriptionFormat` (Markdown by `markdownConverter`, plain text by `htmlToPlainText`, HTML as is) with `descriptionComplete: true` (`false` when the cap cut it, §4.3), and `emails` is re-read from it. Jobs without a detail keep their list description (null on today's site) and no `descriptionComplete`.
8. **Failures.** A refusal ends the phase and a page without a JSON-LD description counts as `blocked` or `unknown`, per §4.3. Any other fetch that throws keeps the job's list data and counts as `classifyScrapeError(err).reason`, except a 404 or 410 (the job was taken down after the list was read), which is not a failure, and a fetch cut off by the time budget or the abort signal, which ends the phase without a diagnostic. With any failure the scrape returns `new ScrapeDiagnostics(<first failure's reason>, '<n> of <m> detail fetches failed: <first error>')` with its jobs, which the fan-out reports as `partial`. A list-phase failure that already ended the route early (`stopped at page N: …`) takes precedence over a detail diagnostic. When that list failure is a refusal, as `isRefusalDiagnostics` reads it, no job page is fetched: the host just said stop (code review, 2026-12-07; §4.3). In `browser` fetch mode the Playwright page is closed before the detail phase, which runs over HTTP.

### 4.3 Refusal and truncation rules

The same four rules in Specs 10018, 10019 and 10020 and in plan 8's Global constraints, so Phase E (JobsByLevel) inherits them (cross-cutting review, 2026-12-07):

- **A refused list request stops the job pages.** Whether a list or feed request was refused is read by `isRefusalDiagnostics` (`@ever-jobs/models`), never by a hand-written list of reasons: a plain 429 classifies as `fetch_error` with `429` in its detail, which a reason check lets through. After such a refusal no job page is fetched; cached details still apply.
- **The first refused job page ends the phase.** A job-page fetch that throws a refusal, as `refusalFromScrapeError(err)` reads it (401, 403, 407, a 429 or rate-limit text, a challenge, a crawl-policy `rate_limited` or robots refusal), counts as one failure with that diagnostic (`blocked`, `fetch_error` for a 429, or the crawl policy's own reason) and ends the phase. It is checked before the 404/410 and generic handling. The rest of the budget is not spent on a host that said stop.
- **A page without a JSON-LD description is not automatically `blocked`.** A 200 page that parses to `null` is a failure and is not cached. When the plugin's challenge check flags it (Cloudflare's markers), it counts as `blocked` and ends the phase; otherwise it counts as `unknown` and the phase goes on. The JSON-LD decides whether there is a detail; the challenge check only labels a page that already failed to parse. Reason: the fan-out reads `blocked` as a refusal and stops a multi-location search's remaining locations.
- **A description cut at the cap is not complete.** When the 50,000-character cap (`*_DETAIL_HTML_MAX`) cut the description HTML, the job gets the cut text with `descriptionComplete: false`, and the cached detail carries `truncated: true`.

Here: the list pages and the job pages share `wellfound.com`, so a refused list page stops the job pages. The challenge check is `looksLikeWellfoundChallenge` (`wellfound.parser.ts`), which ignores the CDN's passive detection beacon a normal page carries.

### 4.4 What does not change

- `mapListing` and the list routes. On today's site the list gives `description: null` and no `descriptionComplete`; the legacy `description` and `descriptionSnippet` readings stay for `WELLFOUND_DESCRIPTION_SOURCE` and an older payload.
- `department` from `primaryRoleTitle` (`wellfound.parser.ts:869`), set on the landing pages and null on the feed (section 3.1).

### 4.5 Stability

A process cache does not keep a description stable across restarts (F19); Assay's guard does (plan 8 Phase H item 1, D4). Until it is deployed, a Wellfound job fetched in one run and not the next flips between the full text and null in Assay (F18). Plan 8's Order keeps this spec out of a deployed Trommel until then (0.7.0).

## 5. Data shapes

```ts
// wellfound.constants.ts
export const WELLFOUND_MIN_INTERVAL_MS = 3000;
export const WELLFOUND_CRAWL_POLICY: PluginCrawlPolicy; // { maxConcurrentPerHost: 1, minIntervalMs: 3000 }
export const WELLFOUND_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 25 } as const;
export const WELLFOUND_MAX_DETAIL_FETCHES_ENV = 'WELLFOUND_MAX_DETAIL_FETCHES';
export const WELLFOUND_DETAIL_TIME_BUDGET_MS = 45_000;
export const WELLFOUND_DETAIL_CACHE_MAX = 2000;
export const WELLFOUND_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000;
export const WELLFOUND_DETAIL_HTML_MAX = 50_000;

// wellfound.detail.ts
export interface WellfoundDetail { descriptionHtml: string; truncated?: true }
export interface WellfoundDetailTarget { job: JobPostDto; key: string; url: string }
export const wellfoundDetailRuntime: { now: () => number; budgetSignal: (ms: number) => AbortSignal };
export function parseWellfoundDetail(html: string): WellfoundDetail | null;
export function wellfoundDetailBudget(depth: string | undefined, env?: NodeJS.ProcessEnv): number;
export function resetWellfoundDetailCache(): void;
export function enrichWellfoundJobs(
  client: Pick<HttpClient, 'get'>, targets: WellfoundDetailTarget[], input: ScraperInputDto,
): Promise<ScrapeDiagnostics | undefined>;
```

## 6. Non-goals

- Skills: no public Wellfound page has any (F4, section 3.2).
- `department` and `jobType` on the feed route, and the JSON-LD's `baseSalary`, `employmentType` and `experienceRequirements`: the list's values stay.
- The plugin's own `WELLFOUND_USER_AGENT` (an honest `EverJobs/1.0` string, not a browser's): unchanged.
- The invented landing payloads `fixtures/builders.ts` makes for the service tests: they stay, named as synthetic; the three fixture files that posed as captures are replaced.
- A cache shared across processes or restarts (F19).

## 7. Tests

`__tests__/wellfound.detail.spec.ts`: `detail-5243535.2026-12-07.html` gives `descriptionHtml` over 10,000 characters starting with the posting's HTML, and the other two captures over 3,000; `interstitial.synthetic.html` and the same page with an empty or blank description give `null`; the HTML is cut at 50,000; every job page of the three list captures, built as the plugin builds it, passes `RobotsTxtCache` against `robots.2026-12-07.txt`, and so does every list URL the plugin builds for the captures' routes; `wellfoundDetailBudget` for each depth and `WELLFOUND_MAX_DETAIL_FETCHES` values.

`__tests__/wellfound.service.spec.ts`, with a stub `HttpClient` and `resetWellfoundDetailCache()` before each test: the captured feed gives `description: null` and no `descriptionComplete` before details, and each captured job page's description with `true` after; 30 jobs with `descriptionDepth` unset fetch 25 details, one at a time, the other 5 keep `description: null`; mixed `datePosted` fetches the 25 newest, undated last; `board` fetches none and applies a cached detail with `true`; `WELLFOUND_MAX_DETAIL_FETCHES=3` caps at 3; a second scrape fetches none of the cached 25 and up to 25 others; a stub that advances `wellfoundDetailRuntime.now` by 10 s per detail stops at the time budget with every list job returned; a page that never answers is cancelled by the budget signal; an aborted scrape signal stops the phase; a 404 page is not a failure; a 503 page reports `fetch_error`; a challenge page reports `blocked` and is not cached; `browser` fetch mode fetches the details over HTTP; `department` still comes from `primaryRoleTitle`; the list pages are read with no sleep. The Spec 1708 tests keep `descriptionDepth: 'board'`, so they stay about the list phase.

`__tests__/wellfound.parser.spec.ts`: the tests that read the three replaced fixtures read the dated captures instead, with the values the captures hold; shapes the captures lack (`ONSITE` with `wfhFlexible`, a feed `descriptionSnippet`) are built inline.

## 8. Records

Index row; log entries; `WELLFOUND_MAX_DETAIL_FETCHES` in `.env.example`; a deviations row (ADAPT); `source-wellfound` leaves `pacing`; `docs/API_CHANGELOG.md`'s 2026-12-07 entry and the `descriptionDepth` description in `packages/models/src/dtos/scraper-input.dto.ts` name Wellfound, unset meaning `detail-25`, with Spec 10015's deviations row kept consistent.
