# Spec 10020 — SimplifyJobs: description and skills from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10020 |
| Status       | done |
| Area         | `@ever-jobs/source-simplifyjobs` |
| Last updated | 2026-12-07 |

Plan 8 Phase D ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); findings F5, F18 and F19 and decision D4 in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md); the `descriptionComplete` contract is [Spec 10015](../10015-description-complete/spec.md); the pattern copied is Wellfound's, [Spec 10019](../10019-wellfound-detail-description/spec.md), itself Dice's, [Spec 10018](../10018-dice-detail-description/spec.md), with every review fix of both. Figures are labelled **read** (from code, with the place), **measured** (a request or a script over the captures), **inferred** or **guess**.

## 1. Problem

SimplifyJobs sends Assay no description: 1,536 of 1,536 SimplifyJobs jobs in Assay have none (plan 8 goal, measured). This is by design, not drift: the plugin reads Simplify's published `listings.json` feeds on `raw.githubusercontent.com` ([Spec 1694](../1694-source-simplifyjobs/spec.md)), whose rows carry no description and no skills, and `mapRowToJobPost` sets `description: null` and `skills: null` (`simplifyjobs.mapper.ts:171-216`, read at `7e9c189df`). Each row's job page `https://simplify.jobs/p/{id}` carries the posting's full description and a curated skills list (F5).

The plan's line references were re-checked at `7e9c189df`: `SIMPLIFYJOBS_CRAWL_POLICY` is at `simplifyjobs.constants.ts:83-86`; the mapper comment on the missing description at `simplifyjobs.mapper.ts:166-170`; the client's redirect pin `allowedRedirectHosts: [SIMPLIFYJOBS_RAW_HOST]` at `simplifyjobs.service.ts:239`.

## 2. Live requests (2026-12-08 01:44 to 01:45 UTC; 2026-12-07 20:44 to 20:45 EST)

Six requests, one at a time, at least 2 s apart, User-Agent `Ever Jobs research`, no cookies. Each `simplify.jobs` URL after the first was checked before it was sent with Trommel's `RobotsTxtCache` in `respect`, with the production identity (`EVER_JOBS_DEFAULT_USER_AGENT`) and with `Ever Jobs research`, against the robots.txt of request 1.

| # | URL | Status | Bytes | Robots decision |
| --- | --- | --- | --- | --- |
| 1 | `https://simplify.jobs/robots.txt` | 200 | 788 | |
| 2 | `https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json` (the plugin's new-grad feed, for job ids) | 200 | 1,898,567 compressed | (the plugin's own check, not repeated) |
| 3 | `https://simplify.jobs/p/09b85c76-5ea9-4efa-a54a-fe5548e6c474` | 308 to `/p/09b85c76-…/Home-Energy-Software-Engineer` | 69 | allowed |
| 4 | `https://simplify.jobs/p/09b85c76-5ea9-4efa-a54a-fe5548e6c474/Home-Energy-Software-Engineer` | 200 | 25,629 | allowed |
| 5 | `https://simplify.jobs/p/1fbefab0-42a8-4019-8a10-94be501f7c98` | 308 to `/p/1fbefab0-…/Data-Quality-Analyst` | 60 | allowed |
| 6 | `https://simplify.jobs/p/1fbefab0-42a8-4019-8a10-94be501f7c98/Data-Quality-Analyst` | 200 | 27,214 | allowed |

The feed held 18,096 rows, 3,108 live (`active` and visible); requests 3 to 6 are its two newest live rows (Apple, Software; Ascension, AI/ML/Data). Every `simplify.jobs` answer came from Cloudflare in front of Vercel (`server: cloudflare`, `x-vercel-cache: STALE`) without `cf-mitigated` and without a challenge, so the challenge fixture is `challenge.synthetic.html`, named as such (plan 8, Global constraints). `/jobs/click/{id}` was checked and refused by the same robots.txt, and was not requested.

## 3. What the captures settle

### 3.1 Where the description and the skills sit

Each job page has one JSON-LD `JobPosting` and one `__NEXT_DATA__` script whose `props.pageProps.jobPosting` holds the posting (measured, 2 of 2).

| What | JSON-LD `JobPosting` | `__NEXT_DATA__` `props.pageProps.jobPosting` |
| --- | --- | --- |
| Description | `description`: HTML (`<h3>`, `<p>`, `<ul>`), 3,388 and 5,926 characters, no entity-escaped markup | `description`: the same string, character for character (measured, 2 of 2) |
| Skills | none (keys: `title`, `description`, `datePosted`, `employmentType`, `jobLocation`, `directApply`, `hiringOrganization`, `identifier`, `educationRequirements`, `experienceRequirements`, `validThrough`) | `skills`: an array of `{ name, description, id }` |
| Other | | `requirements[]`, `responsibilities[]`, `desirable[]` (restatements of parts of the description), `functions[]` (role categories), `min_salary`, `max_salary`, `salary_period` (null on both), `url` = `https://simplify.jobs/jobs/click/{id}` |

The description is the posting's full text: on the Apple page it holds the summary, minimum and preferred qualifications, the description and the responsibilities; `requirements[]` repeats 4 of its 5 items in other words (measured). The skills are a curated taxonomy: `Software Testing`, `Data Visualization`, `Data Structures & Algorithms`, `Machine Learning`, `Data Engineering`, `iOS/Swift`, `REST APIs`, `Objective-C`, `DevOps` (Apple, 9) and `Data Analysis` (Ascension, 1). No role title, category or the job's own title among them; role categories live apart, in `functions[]`, which is not read. A skill's `description` is free text, sometimes with stray tokens (`citeturn2search14`), and is not read. Round 1's sample (`Python`, `AWS`, `C/C++`, `Agile`, `Microsoft Azure`, F5) was a third page, not captured here; the plan's test names its skills, and the tests assert the captured ones instead.

So the description comes from the JSON-LD, as Dice and Wellfound (`parseJobPostingLd`, the public structured data, which decides whether a page has a detail), and the skills from `__NEXT_DATA__`, the only place they are.

### 3.2 The redirect

`/p/{id}` answers `308` with a relative `location: /p/{id}/{Title-Slug}` (measured, 2 of 2). The feed has no slug, so the plugin requests `/p/{id}` and follows the hop. `HttpClient` follows a hop that stays in the request's rate-limit bucket inside the same limiter slot (`pacedRedirectHook`, `packages/common/src/http/http-client.ts:1688-1696`, read: `simplify.jobs` has no host policy of its own, so the hop stays in `host:simplify.jobs`), so a job page costs one paced slot and two round trips. The redirect pin must name `simplify.jobs`, or the hop is refused.

### 3.3 robots.txt

`User-agent: *` disallows `/profile`, `/dashboard`, `/tracker`, `/matches`, `/jobs/v2`, `/jobs/click/*`, `/scout/*`, `/refer/*`, `/sso/*`, `/test/*` and a few account and partner paths, then `Allow: /`; there is no `Crawl-delay` and no group for Trommel's product token (measured). `/p/{id}` and `/p/{id}/{slug}` are allowed; `/jobs/click/{id}`, the page's own `jobPosting.url`, is refused (measured with `RobotsTxtCache`). The plugin never requests `jobPosting.url`, and builds the detail URL from the feed row's id alone.

### 3.4 Pacing

`SIMPLIFYJOBS_CRAWL_POLICY` (`{ maxConcurrentPerHost: 1, minIntervalMs: 2000 }`, `simplifyjobs.constants.ts:83-86`) is the plugin's manifest layer. The resolver applies a manifest to every request made under the plugin's site, whatever the host (`resolveCrawlPolicy`, `packages/common/src/http/crawl/resolve.ts:203-213`, read), and the default `rateLimitScope: 'host'` (`defaults.ts:56`) gives `simplify.jobs` its own bucket, `host:simplify.jobs`, next to `host:raw.githubusercontent.com`. So job pages go one at a time, at least 2 s apart, and two concurrent Simplify scrapes queue on the one slot. The scrape's client also sets `minIntervalFloorMs: 2000` (`simplifyjobs.service.ts:238`), which no caller override shortens, and that floor applies to every bucket the client uses. Under `respect`, `HttpClient` checks each job page against `simplify.jobs/robots.txt` through `RobotsTxtCache`; the plugin's own `simplifyjobs.robots.ts` check stays on the feed host.

### 3.5 Request arithmetic

- **Per scrape.** One job page every 2 s: the 45 s time budget reaches about 22 job pages, under the budget of 25 (plan 8, Global constraints). `detail-all` is 100, the plan's figure, which the time budget cuts to about 22 too. The list phase is at most two feed GETs (usually 304s or cache hits, `simplifyjobs.feed-cache.ts`), so a scrape stays near 50 s plus response time, inside the 120 s default fan-out deadline (`apps/api/src/config/search-config.ts:11`) and production's 300 s (inferred). Two concurrent scrapes share the host's slot, so each reaches about 11.
- **Per day.** Assay runs 96 keyword searches a day without `descriptionDepth`. The upper bound is 96 × 25 = 2,400 job pages a day, 4,800 HTTP round trips with the 308s, about 62 MB at 26 KB a page (measured, requests 4 and 6). Fewer in practice: the cache serves jobs fetched within 7 days in the same process (F19: six restarts in 37 hours on 2026-12-05/06), SimplifyJobs jobs are first seen at a median age of 32 days (F19), and each feed holds a few thousand live rows (3,108 new-grad), so most of a run's newest 25 repeat from earlier runs (inferred).
- **Memory.** 2,000 entries of at most 50,000 characters plus a few skills each is at most about 200 MB with two-byte strings; captured descriptions are 3,400 and 5,900 characters, about 20 MB for a full cache (inferred).

## 4. Contract

### 4.1 Detail phase

After `selectPage` and the mapping, `simplifyjobs.detail.ts` enriches the returned jobs, as `wellfound.detail.ts` does (Spec 10019 §4.2):

1. **Cache.** One process-wide `BoundedTtlCache<{ descriptionHtml: string; skills: string[]; truncated?: true }>`, at most `SIMPLIFYJOBS_DETAIL_CACHE_MAX = 2000` entries for `SIMPLIFYJOBS_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000`, keyed by the feed row's id, clock `simplifyDetailRuntime.now`. It holds the JSON-LD description HTML cut at `SIMPLIFYJOBS_DETAIL_HTML_MAX = 50_000` characters and the cleaned skills. A cached detail applies to its job in every depth, `board` included, and costs no budget. `resetSimplifyDetailCache(): void` clears it for tests.
2. **Budget.** `simplifyDetailBudget(depth, env = process.env)`: `SIMPLIFYJOBS_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 100 }`, unset or unknown meaning `detail-25` (Assay sends none); capped by `SIMPLIFYJOBS_MAX_DETAIL_FETCHES` (`SIMPLIFYJOBS_ENV.maxDetailFetches`) when it is a non-negative integer, else ignored with a warning. It counts network fetches, failed ones included.
3. **Order.** Uncached jobs in board order, which is already newest `date_posted` first, then `date_updated`, then id, with undated rows last (`compareRows`, `simplifyjobs.query.ts:123-130`, read), so no second sort.
4. **URL.** `https://simplify.jobs/p/{encodeURIComponent(row.id)}`, never `jobPosting.url` (`/jobs/click/`, refused by robots.txt) and never `/_next/data/{buildId}/…` (its build id changes per deploy). The scrape's client pins redirects to `raw.githubusercontent.com` and `simplify.jobs`.
5. **Fetches.** Through the scrape's `HttpClient`, so the crawl policy's limiter applies, and its robots.txt check under `respect` (the default `polite` preset does not read robots.txt; a 308's target is not checked again; section 3.4). Sequential (`for … await`); no sleep and no retry in the plugin. Before each fetch, the phase stops when the budget is spent, when `simplifyDetailRuntime.now()` has reached the start plus `SIMPLIFYJOBS_DETAIL_TIME_BUDGET_MS = 45_000`, or when `getScrapeContext()?.signal` is aborted; it also stops at the host's first refusal (item 8). Each fetch also carries `simplifyDetailRuntime.budgetSignal(45_000)` (`AbortSignal.timeout` by default), so `HttpClient` cancels a fetch still queued, backing off or in flight when the time budget ends. Jobs not reached keep their feed data. *Amended by [Spec 10024](../10024-detail-phase-deadline/spec.md) (Q-158 B):* 45 s is an upper bound; the time budget is `detailTimeBudgetMs(45_000, undefined, simplifyDetailRuntime.now())`, the smaller of 45 s and the search deadline (`ScrapeContext.deadlineAt`) minus 5 s, floored at 0, and the same value goes to `budgetSignal`. A budget of 0 fetches nothing; cached details still apply.
6. **Parse.** `parseSimplifyDetail(html): { descriptionHtml: string; skills: string[]; truncated?: true } | null`: the first `JobPosting` from `parseJobPostingLd` whose `description` is not blank, else `null` (a challenge, an empty page, a blank description), whatever `__NEXT_DATA__` holds: a skills-only page applies nothing. With a description, `skills` are the `name`s of `__NEXT_DATA__`'s `props.pageProps.jobPosting.skills` that are strings, trimmed, 1 to 60 characters, deduplicated case-insensitively keeping the first casing; `[]` when the script is missing, malformed or has none.
7. **Apply.** The job's `description` becomes the HTML converted per `descriptionFormat` (Markdown by `markdownConverter`, plain text by `htmlToPlainText`, HTML as is) with `descriptionComplete: true` (`false` when the cap cut it, §4.2), and `emails` is read from it. `skills` becomes the cached skills without any equal to the job's title (case-insensitively), or stays `null` when none is left. Jobs without a detail keep `description: null`, `skills: null` and no `descriptionComplete`. Skills are sent only when at least `SIMPLIFYJOBS_MIN_SKILLS = 5` remain after the title filter; a shorter list gives `skills: null` (findings F29: shorter lists were half vague and scored wrong-role profiles at 100% in Assay).
8. **Failures.** A refusal ends the phase and a page without a JSON-LD description counts as `blocked` or `unknown`, per §4.2 (these rules came from the parent session's cross-cutting review of Dice and Wellfound, 2026-12-07; Specs 10018 and 10019 now follow them too). Any other thrown fetch keeps the job's feed data and counts as `classifyScrapeError(err).reason`, except a 404 or 410 (the posting was taken down after the feed was read), which is not a failure, and a fetch cut off by the time budget or the abort signal, which ends the phase without a diagnostic. With any failure the scrape returns `new ScrapeDiagnostics(<first failure's reason>, '<n> of <m> detail fetches failed: <first error>')` with its jobs, which the fan-out reports as `partial`. A feed diagnostic (`partial` for a failed or stale feed) takes precedence over it.
9. **After a refusal.** When a feed request of this scrape was refused, as `isRefusalDiagnostics` (`@ever-jobs/models`) reads its diagnostic (`blocked`, `robots_disallowed` or `robots_unreachable` from the plugin's own robots check of the feed host, `circuit_open`, a crawl-policy `rate_limited`, or a `fetch_error` naming a 429 or rate limit), whether the feed then failed or was served from an older copy, no job page is fetched; cached details still apply. The feeds are on GitHub's host, not Simplify's, so this is caution rather than the job-page host's own answer: a scrape that was just refused sends nothing more, as Wellfound's after a refused list page (Spec 10019 §4.2 item 8). The helper, not a hand-written list of reasons, makes the call: a bare 429 that `HttpClient` passes through classifies as `fetch_error` with `429` in its detail, which a reason check would let through (parent review rule 1).

### 4.2 Refusal and truncation rules

The same four rules in Specs 10018, 10019 and 10020 and in plan 8's Global constraints, so Phase E (JobsByLevel) inherits them (cross-cutting review, 2026-12-07):

- **A refused list request stops the job pages.** Whether a list or feed request was refused is read by `isRefusalDiagnostics` (`@ever-jobs/models`), never by a hand-written list of reasons: a plain 429 classifies as `fetch_error` with `429` in its detail, which a reason check lets through. After such a refusal no job page is fetched; cached details still apply.
- **The first refused job page ends the phase.** A job-page fetch that throws a refusal, as `refusalFromScrapeError(err)` reads it (401, 403, 407, a 429 or rate-limit text, a challenge, a crawl-policy `rate_limited` or robots refusal), counts as one failure with that diagnostic (`blocked`, `fetch_error` for a 429, or the crawl policy's own reason) and ends the phase. It is checked before the 404/410 and generic handling. The rest of the budget is not spent on a host that said stop.
- **A page without a JSON-LD description is not automatically `blocked`.** A 200 page that parses to `null` is a failure and is not cached. When the plugin's challenge check flags it (Cloudflare's markers), it counts as `blocked` and ends the phase; otherwise it counts as `unknown` and the phase goes on. The JSON-LD decides whether there is a detail; the challenge check only labels a page that already failed to parse. Reason: the fan-out reads `blocked` as a refusal and stops a multi-location search's remaining locations.
- **A description cut at the cap is not complete.** When the 50,000-character cap (`*_DETAIL_HTML_MAX`) cut the description HTML, the job gets the cut text with `descriptionComplete: false`, and the cached detail carries `truncated: true`.

Here: the feeds are on GitHub's host, not Simplify's, so the first rule is caution rather than the job-page host's own answer (item 9). The challenge check is `looksLikeSimplifyChallenge` (`_cf_chl_opt`, a `Just a moment` or `Attention Required` title). Not `/cdn-cgi/challenge-platform/`: every live page loads that Cloudflare script (findings F29).

### 4.3 What does not change

- The feeds, their cache, the filters, the paging and the mapping of every feed field (`jobUrl` stays the employer's apply URL).
- `skills: null` and `description: null` for a job without a detail; the mapper's comment now says the detail phase adds them.
- `compensation` stays null: both captures had null salaries on the page, so reading them is not settled (non-goal).

### 4.4 Stability

A process cache does not keep a description stable across restarts (F19); Assay's guard does (plan 8 Phase H item 1, D4; deployed in Assay `v0.3.12` since 2026-12-08 01:33 UTC), and it keeps the stored skills with a stored complete description. Plan 8's Order still ships this spec only with 0.7.0 (Phase I).

## 5. Data shapes

```ts
// simplifyjobs.constants.ts
export const SIMPLIFYJOBS_SITE_HOST = 'simplify.jobs';
export const SIMPLIFYJOBS_JOB_PAGE_BASE = 'https://simplify.jobs/p/';
export const SIMPLIFYJOBS_ENV: { …; maxDetailFetches: 'SIMPLIFYJOBS_MAX_DETAIL_FETCHES' };
export const SIMPLIFYJOBS_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 100 } as const;
export const SIMPLIFYJOBS_DETAIL_TIME_BUDGET_MS = 45_000;
export const SIMPLIFYJOBS_DETAIL_CACHE_MAX = 2000;
export const SIMPLIFYJOBS_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000;
export const SIMPLIFYJOBS_DETAIL_HTML_MAX = 50_000;
export const SIMPLIFYJOBS_SKILL_MAX_CHARS = 60;

// simplifyjobs.detail.ts
export interface SimplifyDetail { descriptionHtml: string; skills: string[]; truncated?: true }
export interface SimplifyDetailTarget { job: JobPostDto; key: string; url: string }
export const simplifyDetailRuntime: { now: () => number; budgetSignal: (ms: number) => AbortSignal };
export function parseSimplifyDetail(html: string): SimplifyDetail | null;
export function looksLikeSimplifyChallenge(html: string): boolean;
export function simplifyDetailBudget(depth: string | undefined, env?: NodeJS.ProcessEnv): number;
export function simplifyJobPageUrl(rowId: string): string;
export function resetSimplifyDetailCache(): void;
export function enrichSimplifyJobs(
  client: Pick<HttpClient, 'get'>, targets: SimplifyDetailTarget[], input: ScraperInputDto, fetchAllowed?: boolean,
): Promise<ScrapeDiagnostics | undefined>;
```

## 6. Non-goals

- `/_next/data/{buildId}/p/{id}/{slug}.json` (12 KB instead of 26 KB, F5): the build id changes per deploy, so it needs state and a retry path.
- `requirements[]`, `responsibilities[]`, `desirable[]`, `functions[]`, the salary fields, `sponsors_h1b` and the page's locations: the description already holds the text, and the feed's values stay.
- Mapping `functions[]` or `category` to `skills`: they are role categories (F9).
- The plugin's own `SIMPLIFYJOBS_USER_AGENT`: unchanged (the global policy's identity is what goes on the wire, Spec 1690).
- Requesting `/p/{id}/{slug}` to save the 308's round trip: the slug rule is not known for titles with punctuation, and the hop costs no extra limiter slot (section 3.2).
- A cache shared across processes or restarts (F19).

## 7. Tests

`__tests__/simplifyjobs.detail.spec.ts`: `job-09b85c76.2026-12-07.html` gives `descriptionHtml` of 3,388 characters starting with the posting's HTML and its nine skills in page order; `job-1fbefab0.2026-12-07.html` gives 5,926 characters and `['Data Analysis']`; `challenge.synthetic.html`, an empty page, and the Apple page with a blank JSON-LD description (its skills kept) give `null`; a page without `__NEXT_DATA__` or with a malformed one gives the description and `[]`; skills are trimmed, deduplicated case-insensitively keeping the first casing, and an entry over 60 characters, empty or not a string is dropped; the HTML is cut at 50,000; a posting whose text contains a challenge phrase still parses; `looksLikeSimplifyChallenge` flags the challenge page and neither capture nor a plain page; `simplifyJobPageUrl` builds `/p/{id}`, and that URL and its 308 target pass `RobotsTxtCache` against `robots.2026-12-07.txt`, while the captured `jobPosting.url` (`/jobs/click/…`) is refused; `simplifyDetailBudget` for each depth and `SIMPLIFYJOBS_MAX_DETAIL_FETCHES` values.

`__tests__/simplifyjobs.service.spec.ts`, with a stub `HttpClient`, `resetSimplifyDetailCache()` and the replaceable clock and budget signal before each test: the captured feed rows and their captured pages give each job its description with `descriptionComplete: true` and its skills, and `board` gives `description: null`, `skills: null`, no `descriptionComplete` and no job-page request; a skill equal to the job's title is dropped; 30 jobs with `descriptionDepth` unset fetch 25 pages one at a time, the other 5 keep `description: null`; jobs come newest first, undated last; `board` applies a cached detail with `true`; `SIMPLIFYJOBS_MAX_DETAIL_FETCHES=3` caps at 3; a second scrape fetches none of the cached 25 and up to 25 others; a stub that advances `simplifyDetailRuntime.now` by 10 s per page stops at the time budget with every job returned; a page that never answers is cancelled by the budget signal; an aborted scrape signal stops the phase; a 404 page is not a failure; a 503 page reports `fetch_error`; a challenge page reports `blocked`, ends the phase and is not cached; a page without a JSON-LD description that is no challenge reports `unknown`, the phase goes on, and it is not cached; a first job page answering 403 or 429 makes exactly one job-page request and reports `blocked` or `fetch_error`; a feed refused with 403, a plain 429, a 429 past its `Retry-After` or by the feed host's robots.txt leads to no job-page request, and a cached detail still applies; no requested URL contains `/jobs/click/` and every job-page URL passes `RobotsTxtCache` against the fixture; the client pins redirects to both hosts. The Spec 1694 tests run with `descriptionDepth: 'board'`, so they stay about the feeds, and an unexpected job-page request in them fails.

## 8. Records

Index row; log entries; `SIMPLIFYJOBS_MAX_DETAIL_FETCHES` in `.env.example`; a deviations row (ADAPT); `source-simplifyjobs` is on no list of `scripts/__tests__/fixtures/plugin-rules-baseline.json`, so none changes; `docs/API_CHANGELOG.md`'s 2026-12-07 entry and the `descriptionDepth` description in `packages/models/src/dtos/scraper-input.dto.ts` name SimplifyJobs, unset meaning `detail-25`, with Spec 10015's deviations row kept consistent; the plugin's `@SourcePlugin` description says it reads the job pages too.
