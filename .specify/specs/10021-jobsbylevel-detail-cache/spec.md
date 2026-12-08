# Spec 10021 — JobsByLevel: keep details a week and respect the daily limit

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10021 |
| Status       | done |
| Area         | `@ever-jobs/source-jobsbylevel` |
| Last updated | 2026-12-07 |

Plan 8 Phase E ([`docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md`](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md)); findings F6, F18, F19, F20 and F28 and decision D5 (with D5a) in [`docs/plans/2026-12-07-description-skills-findings.md`](../../../docs/plans/2026-12-07-description-skills-findings.md), decided in [Q-155](../../../docs/questions.md); the `descriptionComplete` contract is [Spec 10015](../10015-description-complete/spec.md). This spec amends [Spec 1693](../1693-source-jobsbylevel/spec.md) (FR-8, FR-11, NFR-2, NFR-3, §7.3, §7.4 and D-14) and brings its detail phase onto the rules of the three built detail phases, [Spec 10018](../10018-dice-detail-description/spec.md) (Dice), [Spec 10019](../10019-wellfound-detail-description/spec.md) (Wellfound) and [Spec 10020](../10020-simplifyjobs-detail/spec.md) (SimplifyJobs). Figures are labelled **read** (from code, with the place), **measured** (a request, a log or a script) or **inferred**.

## 1. Problem

JobsByLevel sends Assay a description on 2.2% of its 4,295 jobs (F28, measured 2026-12-08 01:43 UTC). Three things in the plugin cause it:

1. **The per-run budget is 5.** `JOBSBYLEVEL_DETAIL_BUDGET['detail-25']` is 5 (`jobsbylevel.constants.ts:98-102`, read at `329b1f5a9`), and Assay sends no `descriptionDepth`, so each scrape reads at most 5 details (F6). A cache hit spends one of the 5 (`enrich`, `jobsbylevel.service.ts:644-674`, read: `attempted++` before the cached read).
2. **The daily cap is the binding limit, and the plugin keeps knocking.** JobsByLevel's MCP server refuses `get_job` after a daily fair-use limit of about 300 reads per client, reset at 00:00 UTC (F20). Production reaches it at about 15:00 UTC (measured on 2026-12-06 and 2026-12-07) and then spends one refused call in each of the day's remaining ~36 runs, which return no description at all.
3. **Details are kept 10 minutes.** The detail cache shares the page cache's TTL (`plan.cacheTtlMs`, `jobsbylevel.service.ts:289, 437, 452`, read), which an override caps at 24 h (`:265`). Assay overwrote a stored description with null whenever a later sync sent none (F18) until its guard (Spec 10015 §4.1, Assay `v0.3.12`) shipped.

Raising the per-run budget alone spends the ~300 sooner and adds no description (F20). What raises coverage: spend each day's reads on jobs not read before, keep what was read for a week and send it on every run, and stop asking after the day's refusal.

## 2. Evidence

### 2.1 The daily refusal (production logs, read-only)

`kubectl logs -n trommel deploy/trommel-api --since=24h | grep -i 'fair-use'` (2026-12-08 02:14 UTC) gave the refusal on every run from 15:15 UTC on 2026-12-07, each as the plugin logged it:

```
Level detail <slug> failed: MCP tool error: Rate limit reached (HTTP 429 equivalent): daily fair-use limit for full listing detail from this client, resets at 00:00 UTC. Every result of search_jobs includes a "url" to the complete listing on https://jobsbylevel.com; use it to read or apply. Assistants on AI platforms are not a
```

The text ends mid-word because `responseError` cuts the diagnostic at 300 characters (`jobsbylevel.helpers.ts:52-54`, read); the server's full text is longer. It begins as plan 8 Step 1 expected. It arrives as an MCP tool error (`result.isError: true`, the text in `result.content[0].text`), which `parseMcpToolPayload` already classifies as `fetch_error` because it names a rate limit (`jobsbylevel.helpers.ts:461-464`, read), and `isRefusalDiagnostics` reads as a refusal.

The fixture `__tests__/fixtures/jobsbylevel-get-job-daily-limit.synthetic.json` holds that text as logged, inside the JSON-RPC envelope of the not-found capture below (§2.2). It is named `synthetic` because the envelope was not logged and could not be captured: the workstation is counted apart from production and was under its cap (F20), and spending a client's cap to capture the refusal is what D5 says not to do.

### 2.2 The not-found answer (one live request)

One `tools/call` of `get_job` for a slug that does not exist, from a workstation (2026-12-08 02:14:51 UTC, 2026-12-07 21:14 EST, User-Agent `Ever Jobs research`, the plugin's headers, no session):

| Request | Status | Body |
| --- | --- | --- |
| `POST https://jobsbylevel.com/mcp` `get_job` `{ "id_or_slug": "no-such-listing-at-example-000000" }` | 200, `x-ratelimit-remaining: 59` | `{"result":{"content":[{"type":"text","text":"No listing found for \"no-such-listing-at-example-000000\"."}],"isError":true},"jsonrpc":"2.0","id":1}` |

So the MCP server's not-found is a tool error whose text begins `No listing found`, distinct from the refusal. Today `parseMcpToolPayload` reads it as `unknown` (read), so a listing taken down between `search_jobs` and `get_job` counts as a failure. Saved as `__tests__/fixtures/jobsbylevel-get-job-not-found.2026-12-07.json`, verbatim. This was the only live request this spec made.

### 2.3 Pacing and time

Detail reads take 0.17 to 0.22 s (F20, measured); the plugin paces every request to the host at least 1.1 s apart, twice (its module pacer and `JOBSBYLEVEL_CRAWL_POLICY`, which overlap, F20). So 25 reads take about 28 s and 40 about 44 s (inferred).

## 3. What changes in Spec 1693

| Spec 1693 | Was | Now |
| --- | --- | --- |
| FR-8 | `board` 0, default / `detail-25` 5, `detail-all` 25; a 30 s time budget | `board` 0, unset / `detail-25` 25, `detail-all` 40 **network reads**, cached details free; a 45 s time budget; the daily mark (§4.3) |
| FR-11 | one TTL (10 min) for listings and details, 200 detail entries | listings keep 10 min (`JOBSBYLEVEL_CACHE_TTL_MS`); details 7 days (`JOBSBYLEVEL_DETAIL_CACHE_TTL_MS`, 0 to 30 days), at most 2,500 entries |
| NFR-2 | 1 listing + 5 detail | 1 listing + at most 25 detail, fewer once cached; none after the daily refusal |
| NFR-3 | 25 detail | 40 detail |
| §7.3 | | adds `JOBSBYLEVEL_DETAIL_CACHE_TTL_MS` |
| §7.4 "Detail reads failed" | `partial` "`<failed>/<attempted>` detail fetches failed" | the first failure's reason, "`<n> of <m> detail fetches failed: <first error>`" (§4.1 item 9) |
| D-14 | a refusal stops the reads and is returned as is | the first refusal counts as one failure and ends the phase (§4.2); the daily refusal also sets the daily mark (§4.3) |

D-09 stands: `get_job`'s description is plain text and is returned as is for every `descriptionFormat`; only the feed path's JSON-LD HTML is converted.

## 4. Contract

### 4.1 Detail phase

`enrich` in `jobsbylevel.service.ts` keeps its place and its callers (the MCP transport, and the feed transport's enrichment when no filter needs a listing page). It becomes:

1. **Cache first.** One module-level `JobsByLevelTtlCache` (`jobsByLevelDetailCache`, `jobsbylevel.state.ts`), keyed by transport and slug (`mcp:<slug>`, `html:<slug>`), at most `JOBSBYLEVEL_DETAIL_CACHE_MAX = 2500` entries, TTL `plan.detailCacheTtlMs`: `JOBSBYLEVEL_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000`, or the environment variable of the same name when it is an integer, clamped to 0 to 30 days (0 turns the detail cache off). `JOBSBYLEVEL_CACHE_TTL_MS` governs the listing cache only. Every candidate with a cached detail gets it, at no budget cost, in every depth (`board` included), also after a refused listing (item 5) and while the daily mark is active (§4.3). 2,500 holds a week of the ~300 a day (2,100) with room.
2. **Budget.** `detailBudgetFor(depth)`: `JOBSBYLEVEL_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 40 }`, unset or unknown meaning `detail-25` (Assay sends none). No `JOBSBYLEVEL_MAX_DETAIL_FETCHES`: the daily cap governs (plan 8, Global constraints). The budget counts network reads, failed ones included.
3. **Order.** Uncached candidates newest `datePosted` first (`Candidate.postedMs`); ties keep board order; undated last, in board order. One read at a time (`for … await`).
4. **Stops.** Before each read, the phase stops when the budget is spent, when `jobsByLevelRuntime.now()` has reached the phase's start plus `JOBSBYLEVEL_DETAIL_TIME_BUDGET_MS = 45_000`, when `getScrapeContext()?.signal` is aborted, or when the daily mark is active (§4.3). 45 s is under the 120 s default fan-out deadline (`apps/api/src/config/search-config.ts:11`) after a listing of about 6 to 15 s (F20, measured). *Amended by [Spec 10024](../10024-detail-phase-deadline/spec.md) (Q-158 B):* 45 s is an upper bound; the time budget is `detailTimeBudgetMs(45_000, undefined, jobsByLevelRuntime.now())`, the smaller of 45 s and the search deadline (`ScrapeContext.deadlineAt`) minus 5 s, floored at 0, and the same value goes to `budgetSignal`. A budget of 0 fetches nothing; cached details still apply.
5. **Signals.** Each read carries `jobsByLevelRuntime.budgetSignal(JOBSBYLEVEL_DETAIL_TIME_BUDGET_MS)` (`AbortSignal.timeout` by default; tests replace it), created once per phase, as `signal` on the `HttpClient` request: `callTool` passes it to `client.post` for `get_job`, `fetchHtmlDetail` to `client.get` for a listing page. `HttpClient` combines a caller's signal with the scrape context's (`combineSignals(nativeOwn, ctx?.signal)`, `packages/common/src/http/http-client.ts:1302-1308`, read), so the scrape's abort reaches the request without more code. A read cut off by either signal ends the phase without a diagnostic and is not counted as a failure. The per-request timeout `min(requestTimeout, 20 s)` stays.
6. **Parse.** A `get_job` payload is a detail only when `description_text` is a non-empty string; a listing page only when its JobPosting JSON-LD has a non-empty `description`. Anything else is a failure and is not cached (§4.2). The description is cut at `JOBSBYLEVEL_DETAIL_TEXT_MAX = 50_000` characters before it is cached; a cut one carries `truncated: true`.
7. **Apply.** The description (plain text as is; JSON-LD HTML converted per `descriptionFormat`) with `descriptionComplete: true`, or `false` when `truncated`; `emails` re-read from it. Skills: the listing's `tools` merged with `get_job`'s `skills`, as today, then each trimmed, 1 to 60 characters (`JOBSBYLEVEL_SKILL_MAX_CHARS`), deduplicated case-insensitively keeping the first casing, and not equal to the job's title (case-insensitively); slugs such as `ml-ops` are sent as received. No skill left gives `skills: null`, as the mapping gives today. A job without a detail keeps `description: null` and no `descriptionComplete`. The listing-level rules (title, `null` when empty) apply to the listing's own `tools` too.
8. **Not found.** The MCP tool error `No listing found …` (§2.2), or a 404 or 410 on an HTML listing page, keeps the job's list data and is not a failure. Over MCP a 404 or 410 is a failure: the server answers a missing listing with 200 and a tool error, so a 404 means `/mcp` itself is gone (code review, 2026-12-07).
9. **Failures.** Any other failed read keeps the job's list data, is counted, and the phase goes on. With any failure the scrape returns its jobs with `new ScrapeDiagnostics(<first failure's reason>, '<n> of <m> detail fetches failed: <first error>')`, `m` the network reads made; the fan-out reports it as `partial`. A listing diagnostic takes precedence over it (unchanged).

### 4.2 Refusal and truncation rules

The same four rules in Specs 10018, 10019 and 10020 and in plan 8's Global constraints, so Phase E (JobsByLevel) inherits them (cross-cutting review, 2026-12-07):

- **A refused list request stops the job pages.** Whether a list or feed request was refused is read by `isRefusalDiagnostics` (`@ever-jobs/models`), never by a hand-written list of reasons: a plain 429 classifies as `fetch_error` with `429` in its detail, which a reason check lets through. After such a refusal no job page is fetched; cached details still apply.
- **The first refused job page ends the phase.** A job-page fetch that throws a refusal, as `refusalFromScrapeError(err)` reads it (401, 403, 407, a 429 or rate-limit text, a challenge, a crawl-policy `rate_limited` or robots refusal), counts as one failure with that diagnostic (`blocked`, `fetch_error` for a 429, or the crawl policy's own reason) and ends the phase. It is checked before the 404/410 and generic handling. The rest of the budget is not spent on a host that said stop.
- **A page without a JSON-LD description is not automatically `blocked`.** A 200 page that parses to `null` is a failure and is not cached. When the plugin's challenge check flags it (Cloudflare's markers), it counts as `blocked` and ends the phase; otherwise it counts as `unknown` and the phase goes on. The JSON-LD decides whether there is a detail; the challenge check only labels a page that already failed to parse. Reason: the fan-out reads `blocked` as a refusal and stops a multi-location search's remaining locations.
- **A description cut at the cap is not complete.** When the 50,000-character cap (`*_DETAIL_HTML_MAX`) cut the description HTML, the job gets the cut text with `descriptionComplete: false`, and the cached detail carries `truncated: true`.

Here: the "list request" is `search_jobs` on `jobsbylevel.com/mcp` (or `/feed.xml` on the feed transport) and the "job pages" are `get_job` on the same endpoint (or `/jobs/<slug>`), so one host answers both and a refused listing stops every detail read. A refused read is either an exception `refusalFromScrapeError` reads, or the plugin's own `JobsByLevelResponseError` whose diagnostic `isRefusalDiagnostics` reads as one: an MCP tool error naming a rate limit or 429 (`fetch_error`), the daily fair-use text among them, and an HTML body from the MCP endpoint (`blocked`). On the MCP path, "a page without a JSON-LD description" is a `get_job` payload without `description_text`, `unknown`; a challenge there is the HTML body, already `blocked`. On the feed path the challenge check is `looksLikeChallenge` (`@ever-jobs/models`). The cap is `JOBSBYLEVEL_DETAIL_TEXT_MAX`, on the plain text or the HTML, whichever the transport gives.

### 4.3 The daily mark

`parseMcpToolPayload`'s `isError` branch matches `daily fair-use limit` case-insensitively (`JOBSBYLEVEL_DAILY_LIMIT_RE`) and marks the thrown error as the daily limit; its diagnostic stays `fetch_error`, so §4.2 ends the phase at it. `callTool` then calls `markJobsByLevelDailyLimit(jobsByLevelRuntime.now())` (`jobsbylevel.state.ts`), which holds until the next 00:00 UTC. While `jobsByLevelDailyLimitActive(now)` is true, the detail phase makes no uncached read on either transport (D5: no listing pages to get past the cap), cached details still apply, and the skip adds no diagnostic: the scrape reports what it would report without a detail phase. The feed transport's filter reads (Spec 1693 D-11, a listing page per candidate to judge remote, location or AI level) also serve cached details and stop at the first uncached candidate while the mark is active. *Amended by [Spec 10024](../10024-detail-phase-deadline/spec.md) §2.3 (review):* they skip each uncached candidate instead, so a cached one later in the feed still counts.

While the mark is active, the feed transport's remote, location or AI-level filter loop skips each uncached job (Spec 10024 §2.3; it stopped at the first one before), with no diagnostic of its own; the mark is set only by `callTool`, so this happens only on the MCP-to-feed fallback, whose result already reports the MCP failure or `partial` "served from the RSS feed" (accepted, code review 2026-12-07). A listing page whose JSON-LD has location or remote data but no description is now `unknown` and its job dropped from a filtered feed result, where it used to be applied; no captured page lacks the description (accepted).

The mark is module state, in memory, by design: a restart costs one refused call, and each process (each API replica) learns the refusal once a day. `resetJobsByLevelState()` clears it with the caches and the pacer.

### 4.4 Arithmetic

- **Per scrape.** At most 25 `get_job` reads (`detail-all`: 40) at 1.1 s each, about 28 s (44 s); the 45 s time budget is the backstop. Listing plus details stay under 60 requests a minute (operator fair use, Spec 1693 NFR-1).
- **Per day.** Assay's 96 keyword runs could ask for 96 × 25 = 2,400 reads; the server's cap stops them at about 300 per client (F20). With the 7-day cache those 300 go to jobs not read before, the first ~12 runs after 00:00 UTC spend them (inferred, at about 25 uncached candidates a run), and from then on each run sends every cached description back at no cost. After the refusal, the day's later runs make no `get_job` call instead of one refused call each (about 36 a day saved, F20).
- **Coverage.** About 2,100 described slugs after a week in one long-lived process (inferred); restarts (F19: six in 37 hours) empty the cache, and Assay's guard keeps a stored complete description across them (Spec 10015 §4.1). The figure to check is Q-157's, a week after 0.7.0.
- **Memory.** 2,500 entries of at most 50,000 characters is at most about 250 MB with two-byte strings; captured `get_job` bodies are 4.4 to 6.8 KB (F20) and Assay's p50 description is 5,762 characters (F28), so a full cache is about 15 to 30 MB (inferred), inside production's 2 GiB.

### 4.5 What does not change

- The listing: `search_jobs` arguments, paging, filters, the listing cache, the feed fallback and its refusal rule (D-13), the mapping of every listing field.
- The pacer and `JOBSBYLEVEL_CRAWL_POLICY`; the robots.txt guard; the per-request timeout.
- D-09: plain-text `get_job` descriptions are not converted.
- No HTML listing pages to get past the cap, and no email to JobsByLevel for a higher limit (D5, D5a).

## 5. Data shapes

```ts
// jobsbylevel.constants.ts
export const JOBSBYLEVEL_DETAIL_BUDGET = { board: 0, 'detail-25': 25, 'detail-all': 40 };
export const JOBSBYLEVEL_DETAIL_TIME_BUDGET_MS = 45_000;
export const JOBSBYLEVEL_DETAIL_CACHE_MAX = 2500;
export const JOBSBYLEVEL_DETAIL_CACHE_TTL_MS = 7 * 24 * 3_600_000;
export const JOBSBYLEVEL_DETAIL_CACHE_TTL_MAX_MS = 30 * 24 * 3_600_000;
export const JOBSBYLEVEL_DETAIL_CACHE_TTL_ENV = 'JOBSBYLEVEL_DETAIL_CACHE_TTL_MS';
export const JOBSBYLEVEL_DETAIL_TEXT_MAX = 50_000;
export const JOBSBYLEVEL_SKILL_MAX_CHARS = 60;
export const JOBSBYLEVEL_DAILY_LIMIT_RE = /daily fair-use limit/i;
export const JOBSBYLEVEL_NOT_FOUND_RE = /^no listing found\b/i;

// jobsbylevel.state.ts
export const jobsByLevelRuntime: {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  budgetSignal: (ms: number) => AbortSignal;
};
export function markJobsByLevelDailyLimit(nowMs: number): void;
export function jobsByLevelDailyLimitActive(nowMs: number): boolean;
export function resetJobsByLevelState(): void; // also clears the daily mark

// jobsbylevel.helpers.ts
export class JobsByLevelResponseError extends Error {
  constructor(diagnostics: ScrapeDiagnostics, kind?: 'daily_limit' | 'not_found');
}

// jobsbylevel.types.ts
export interface JobsByLevelDetail { /* … as before … */ truncated?: true }
```

## 6. Non-goals

- Reading `/jobs/<slug>` HTML on the MCP transport to get past the cap (D5).
- Asking JobsByLevel for a higher limit (D5a).
- A cache shared across processes or restarts (F19); Redis is a separate decision.
- Humanising slugs (`ml-ops` to "ML Ops") or folding near-duplicates (`hugging-face`, `huggingface`): a display-name map is a guess until a larger sample (F20 §5).
- Retiring the module pacer (Spec 1693 D-12), which keeps the plugin on the `pacing` baseline list.
- Adding `/claim/` to the robots.txt disallow list (F20: no code path builds it).

## 7. Tests

`__tests__/jobsbylevel.helpers.spec.ts`: the daily-limit fixture throws a `fetch_error` refusal marked `daily_limit`; the not-found capture throws one marked `not_found`; `detailFromMcpItem` and `parseDetailPage` cut a description over 50,000 characters and mark it; `detailBudgetFor` gives 25 unset, 25 `detail-25`, 40 `detail-all`, 0 `board`; `mergeSkills` keeps 60 characters and drops 61.

`__tests__/jobsbylevel.service.spec.ts`, with the injected clock and budget signal:

- Cache first: 30 candidates with 20 cached get 30 descriptions and make 10 `get_job` calls; `board` makes none and applies a cached detail with `descriptionComplete: true`; after a refused listing page, and while the daily mark is active, a cached detail still applies.
- Budget: unset depth makes 25 uncached reads of 30, newest `datePosted` first, ties in board order, undated last, one at a time; `detail-all` makes 40; a failed read counts.
- Stops: a stub that advances the clock 10 s a read stops at 45 s with every job returned; an aborted scrape signal stops before a read; a read cut off by the budget signal or the scrape's abort ends the phase with no diagnostic.
- Each `get_job` and listing-page read carries the budget signal.
- Refusals: a listing refused with 429 (or 403) leads to no `get_job` call; the first 429 or 403 read makes exactly one call and reports `fetch_error` or `blocked`; the daily-limit fixture makes no further `get_job` call in that scrape or a later one before 00:00 UTC, adds no diagnostic to the later one, and reads again after 00:00 UTC; `resetJobsByLevelState` clears the mark.
- A `get_job` payload without `description_text` reports `unknown`, the phase goes on, and it is not cached; a not-found read (the capture, or a 404 on an HTML page) is no failure, a 404 from `/mcp` is; a 503 reports `fetch_error` as "`1 of <m> detail fetches failed: …`".
- A description over 50,000 characters gives `descriptionComplete: false`, and so does its cache hit under `board`; a fetched job gets `true` and `get_job`'s skills merged with the listing's `tools`; a skill equal to the title or over 60 characters is dropped.
- Cache: a detail 6 days 23 hours old is served from cache while the listing cache has expired; at 7 days it is read again; `JOBSBYLEVEL_DETAIL_CACHE_TTL_MS` above 30 days is clamped and 0 turns it off; `JOBSBYLEVEL_CACHE_TTL_MS` no longer changes the detail TTL. The 2,500-entry cap is the existing `JobsByLevelTtlCache` eviction with a new constant, not tested again.

Every new service test is also run against the old service, to show it fails there.

## 8. Records

Index row; log entries; `JOBSBYLEVEL_DETAIL_CACHE_TTL_MS` in `.env.example`; a deviations row (ADAPT) naming the refusal and truncation rules and the daily mark; `source-jobsbylevel` stays on the `pacing` list of `scripts/__tests__/fixtures/plugin-rules-baseline.json` (the module pacer stays) and is on no other; `docs/API_CHANGELOG.md`'s 2026-12-07 entry and the `descriptionDepth` description in `packages/models/src/dtos/scraper-input.dto.ts` say JobsByLevel's numbers (unset means `detail-25`, 25 reads; `detail-all` 40), with Spec 10015's deviations row kept consistent.
