# Spec 10008 — Fairness in the search fan-out

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10008 |
| Status       | draft |
| Area         | Search fan-out (`JobsService`), per-host limiter, scrape context |
| Last updated | 2026-12-05 |

This is a draft for the owner to decide on. §4 lays out the options, §4.4 names a default, and §5 to §7 are written for that default. Nothing is built until Q-148 (§8) is decided.

## 1. Problem

One slow host bucket can hold every fan-out worker, and the rest of the catalogue then waits behind it.

Spec 10007 Task 7 measured it (`apps/api/src/jobs/__tests__/jobs.service.crawl-delay-fanout.spec.ts`, numbers in `docs/log.md`, entry "Spec 10007 Task 7"). The real `HttpClient`, `HostLimiter`, `RobotsTxtCache` and `JobsService` fan-out ran against loopback stubs with 64 workers, no deadline and `respect`. 181 sources shared one origin that sent `Crawl-delay: d` under Lever's limits, with 100 sources on their own origins before that block and 100 after it. Every stub answered in 50 ms.

| d | Pass | All 181 done | Whole fan-out | After-block finish p50 / max | First after-block start |
| --- | --- | --- | --- | --- | --- |
| 1 s | with delay | 180.47 s | 180.47 s | 120.88 / 122.55 s | 117.41 s |
| 1 s | without | 1.11 s | 1.25 s | 1.14 / 1.25 s | 0.78 s |
| 0.1 s | with delay | 18.47 s | 18.47 s | 13.38 / 13.88 s | 12.11 s |
| 0.1 s | without | 1.14 s | 1.30 s | 1.18 / 1.30 s | 0.81 s |

The first source after the block starts at (181 − 64) × d: the block takes all 64 workers, and each frees only when the paced host grants it a start. The sources after the block finish 98 times later at d = 1 s. Spec 10007 §4.2 set the bound at one quarter later, so by Q-147 D this spec follows, and `respect` is not turned on in the deployment before it lands.

Why it happens, read from the code at `7b3f2130`:

- **The pool walks one cursor.** `Math.min(concurrency, n)` workers each take `cursor++` over `selectedScrapers` and await the whole scrape before taking the next (`apps/api/src/jobs/jobs.service.ts:961-1091`). Concurrency is 64 (`jobs.service.ts:165`). `selectedScrapers` keeps the registry's order (`jobs.service.ts:732-772`).
- **A queued request holds its worker.** `HttpClient` awaits `limiter.acquire(bucket, limits)` inside the scrape (`packages/common/src/http/http-client.ts:1467`), and `maxQueueWaitMs` is 0, no limit (`packages/common/src/http/crawl/defaults.ts:60`). The limiter serves each bucket first in, first out (`packages/common/src/http/crawl/host-limiter.ts:370-386`).
- **A Crawl-delay paces the whole bucket.** It becomes `minIntervalMs = max(policy.minIntervalMs, crawlDelayMs)` on the bucket `host:<host>` (`http-client.ts:884,1299,1435`), whatever the host's own `maxConcurrentPerHost` allows.
- **The sources of one shared host sit together.** 181 company plugins delegate to `source-ats-lever`, whose one request goes to `api.lever.co` (`packages/plugins/source-ats-lever/src/lever.constants.ts:2`), and they sit almost contiguously in dispatch order (positions about 1187 to 1366 of 1,774, Spec 10007 §1, not recounted here).

The same shape appears without robots.txt: a bucket cooling down after a 429 (`host-limiter.ts:265-280`), or any bucket whose queue is longer than the workers left.

## 2. Scope

1. **A source whose requests only wait in a limiter queue no longer holds a fan-out worker** (§5.1, §5.2). This is the default of §4.4; Q-148 decides it.
2. **The Task 7 measurement re-run as the acceptance check**, with the pass bound of §6 T8.
3. **The operator docs say what changed**: `docs/CRAWL_POLICY.md` §12 (what is left before `respect`), the fan-out section of the search docs, `.env.example` for the one new setting.
4. A row in `docs/upstream-review/deviations.md` for every changed upstream file.

## 3. Non-goals

- **Per-host politeness.** The limiter grants the same requests at the same times: `maxConcurrentPerHost`, `minIntervalMs`, Crawl-delay, cool-downs and first-in-first-out order per bucket do not change. The 181 sources on a `Crawl-delay: 1` host still take 180 s.
- **Turning `respect` on.** It stays off in the deployment until this spec lands (Spec 10007 §3), and stays the owner's call after it.
- **The fan-out deadline.** `EVER_JOBS_FANOUT_DEADLINE_MS` stays a deployment setting sized from the measurement (Spec 10007 §4.2), at or under Assay's D19 ceiling of about 420 s.
- **Refusing queued requests early.** `maxQueueWaitMs` would free the workers by failing the sources that wait, which loses the sources this spec is meant to keep.
- **The wait between locations.** In multi-location mode a source's worker also sleeps through the location interval (`jobs.service.ts:838-843`). That is a different wait and stays as it is.
- **Changing which sources a deadline cuts** (option C). See §4.2.

## 4. Design options

### 4.1 What the fan-out can know, and when

The options differ in what they need to know before a source starts. Read from the code on 2026-12-05:

- **Plugin metadata does not name a host.** `IPluginMetadata` carries `site`, `category`, `isAts`, `companyDomains` (the company's own domain, used for lookup) and `crawl` (`packages/plugin/src/interfaces/plugin-metadata.interface.ts:8-124`). No field names the host a plugin calls or the ATS it delegates to. No plugin declares `crawl` in its decorator (`grep -rlE "^\s*crawl: \{" packages/plugins --include='*.service.ts'` finds none).
- **Delegation lives in the method body.** A company plugin on an ATS calls `this.registry?.getScraper(Site.LEVER)` inside `scrape()` (for example `packages/plugins/source-company-belvederetrading/src/belvederetrading.service.ts:54`). 784 of the 1,661 company plugins delegate this way, each to exactly one backend:

  | Backend | Company plugins | Host of the backend's requests | One shared bucket? |
  | --- | --- | --- | --- |
  | Ashby | 220 | `api.ashbyhq.com` | yes |
  | SmartRecruiters | 217 | `api.smartrecruiters.com` | yes |
  | Lever | 181 | `api.lever.co` | yes |
  | Recruitee | 83 | `{slug}.recruitee.com` | no, one host per tenant |
  | Workday | 55 | `{company}.wd{n}.myworkdayjobs.com` | no, one host per tenant |
  | Greenhouse | 26 | `api.greenhouse.io` | yes |
  | iCIMS, Kula | 1 each | not read | not read |

  Counted with `grep -rhoE "getScraper\(Site\.[A-Z_0-9]+\)" packages/plugins --include='*.ts' --exclude-dir=__tests__ | sort | uniq -c`; hosts from each backend's `*.constants.ts`. So 644 plugins sit on four shared hosts, and that is knowable only by scanning source text. Two more company plugins name `api.ashbyhq.com` directly. The other 877 company plugins make their own requests to hosts that only their code names.
- **The scrape context knows the site, not the host.** `JobsService.scrapeOne` runs each scrape in a `ScrapeContext` with the site, the plugin's crawl defaults and the abort signal (`jobs.service.ts:1601`; `packages/common/src/http/crawl/types.ts:242-272`). A delegating plugin calls its backend inside its own context, so the backend's requests carry the company plugin's site.
- **The limiter knows the queue, at run time only.** Each bucket holds `active` and a `queue` of waiters (`host-limiter.ts:121-133`), and `snapshot()` reports `active` and `queued` per bucket (`host-limiter.ts:309-323`). Nothing outside tests calls `snapshot()`. A waiter does not record which site or scrape it belongs to (`host-limiter.ts:108-119`). `HttpClient` and `BrowserPool` both build their acquire options in `crawlAcquireOptions` (`http-client.ts:862-884`; `packages/common/src/browser/browser-pool.ts:672,742`), with the scrape context in scope.

So before a source starts, `JobsService` cannot know its bucket. It can learn it three ways: a new metadata field on the 784 delegating plugins (K1), a map remembered from earlier searches in the same process (K2), or a generated map from a source scan (K3). Once a source has started, the limiter knows exactly which requests wait and which hold a slot, with no map at all.

### 4.2 The options

A what-if model of the worker pool (virtual time, not the real code; it reproduces Task 7's shape: others after the block at p50 117 s against 120.88 s measured) gives the "others finish" column. "Stub" is Task 7's layout at d = 1 s with the other sources at 100 ms. "Catalogue" is 1,186 sources, then 181 on the paced host, then 407, with the others assumed to take 2 s each. The model is an estimate; T8 measures the chosen option.

| Option | Others finish, stub (max) | Others finish, catalogue (max) | Needs to know | Fixes the starvation? |
| --- | --- | --- | --- | --- |
| Today, no delay | 0.50 s | 50.3 s | — | — |
| Today, with delay | 121 s | 194 s | — | no |
| A. Interleave by host group | 116 s | 135 s | the group before the start | no, only later |
| B1. Cap per group, defer the rest | 0.40 s | 52.0 s | the group before the start | yes, for known groups |
| B2. A queued source gives its worker back | 1.05 s (250 ms threshold) | 51.5 s | nothing | yes, for every bucket |
| C. Rotating start offset | 121 s | 194 s | nothing | no |

**A. Round-robin dispatch by known host group.** Reorder `selectedScrapers` so the sources of one group are spread through the order.

- Needs the group before the start: K1, K2 or K3.
- It does not fix the problem. Workers reach a paced group's sources faster than the host serves them (in the catalogue model about six a second against one a second), so its waiters still pile up until they hold all 64 workers. The stall comes later and the tail still starves.
- Edge cases: results keep their index, so the response order does not change. A deadline cuts a spread-out set instead of a tail.
- Cost: the reorder is small, the group map is not. Risk: it looks like a fix in a small test and is not one at catalogue size.

**B1. A cap on the workers one group may hold, with the rest deferred.** Before starting a source, the worker looks up its group. If the group already holds its cap of workers (for example 8), the worker puts the source on a deferred list and takes the next. A deferred source starts when its group frees a worker.

- Needs the group before the start. With K3 (a generated map of the four shared ATS hosts) it covers 644 plugins and nothing else. With K2 (learned) it covers any source that used one bucket last time, but the first searches after a restart starve as today. With K1 it needs a new field in 784 upstream plugin files, each a standing deviation.
- Edge cases. Unknown host: its own group, no cap, today's behaviour. A source on several hosts: one group at most, so a wait on its second host is not seen. Multi-location: the cap holds a group's worker for all of a source's locations. Deadline: a source still deferred at the deadline is skipped like any source not started.
- Cost: about 25 lines in the dispatcher, plus the map and what keeps it true. Risk: the cap is one number for every group, and a group whose host is fast is slowed when the cap is under its `maxConcurrentPerHost` (12 or 16 for the ATS hosts).

**B2. A source whose requests only wait gives its worker back.** The limiter tells the fan-out when a scrape has requests queued and none granted. After a threshold (250 ms) the fan-out counts that scrape as parked and starts one more worker. When the scrape is granted a slot, one worker retires at its next turn. The scrape itself never stops or restarts: its request keeps its place in the bucket's queue.

- Needs to know nothing before the start. It uses what the limiter already tracks.
- Edge cases. Unknown host: covered, it is a bucket like any other. Several hosts: covered, the rule is per request. A plugin that runs requests in parallel: parked only while none of them holds a slot. Multi-location: each location's scrape parks and resumes on its own; the worker still waits through the location interval. Deadline: the worker that started the scrape still races it against the deadline and aborts it, so a parked source is cut exactly as a waiting one is today. Cool-downs: a bucket cooling after a 429 parks its waiters too.
- Cost: three notifications in the limiter, one field in the scrape context, a counter per scrape and about 30 lines in the pool. Risk: `concurrency` no longer bounds the scrapes that have started, only the ones doing work (§7, memory). A resumed scrape runs beside 64 others until a worker retires, a short excess bounded by the paced host's `maxConcurrentPerHost`.

**C. A rotating start offset.** Start the cursor at a different index each search so a deadline does not cut the same tail every run.

- It does not touch the starvation. It also does not do what Q-147 hoped: the sources of a paced host queue in dispatch order, and a new global start changes their order only when it lands inside their block (181 of 1,774 positions, about one search in ten). The same tail is cut otherwise. Changing the order inside a group needs the group (K1 to K3), or a per-search shuffle of the whole order.
- With the deadline sized from the measurement, no tail is cut in a normal run, so C would only matter when the deadline is too short for the catalogue.

**D. Combinations.**

- B2 alone: the default of §4.4.
- B1 with K3, then B2 for the rest: two mechanisms where B2 already covers the first one's cases.
- B2 with dispatching known paced groups first: the whole fan-out ends when the paced host does (180 s) instead of 180 s after the cursor reaches the block (216 s in the catalogue model). It needs a group map for a 36 s gain, and both fit the D19 ceiling.
- B2 with a per-search shuffle (C done properly): spreads a deadline's cut across the catalogue. It changes which sources every deadline and job-ceiling stop skips, in every mode, and several tests assert that order.

### 4.3 What B2 changes for a caller

Nothing on the wire. Results, per-source rows, completeness and metrics keep their shape and order. A search with a paced host returns its other sources' results at the same time as without the pacing, and the whole fan-out still ends when the paced host's last source does.

### 4.4 Recommended default

**B2 alone (default — pending Q-148).**

- It is the only option that fixes the starvation with no knowledge of hosts, so it holds for all 1,774 sources from the first search after a start, and for cool-downs as well as Crawl-delay.
- The knowledge A and B1 need is not in the metadata. Getting it means a field on 784 upstream files, a generated map with a freshness check, or a learned map with a cold start that still starves.
- A does not fix the problem, and C neither fixes it nor varies the cut.
- It leaves the limiter's grants untouched, which is the non-goal that matters most.

What it costs is stated in §7: the bound on started scrapes becomes the number of selected sources, and the pool gains state that must stay right at the deadline.

## 5. Contracts

Written for B2. They change if Q-148 picks another option.

### 5.1 The limiter reports a scrape's queue state

- `ScrapeContext` gains one optional field, a watcher the limiter notifies (`packages/common/src/http/crawl/types.ts:242`). `crawlAcquireOptions` passes it from the context in scope into the acquire options, so `HttpClient` requests, the robots.txt fetch and `BrowserPool` navigations are all covered with no change at their call sites.
- `HostLimiter` calls it at three points: a waiter is queued and not granted at once (`acquire`, after its first `pump`), a waiter leaves the queue (granted, or dropped by abort, expiry or a cool-down, through `settle`), and a granted slot is released. Each waiter reports each transition once.
- With no watcher the limiter behaves byte for byte as today. The watcher is told nothing about buckets, hosts or other scrapes.
- The limiter grants the same waiters in the same order at the same times with or without a watcher (§3).

### 5.2 The pool parks a waiting scrape

- **The state.** Per scrape: requests queued, requests holding a slot, and whether it is parked. Per fan-out: scrapes parked now, and workers due to retire.
- **Parked.** A scrape is parked once it has had at least one request queued and none holding a slot for `parkAfterMs` without a break. It stops being parked when one of its requests is granted, or when it has no request queued any more.
- **On park** the fan-out starts one more worker, which takes the next source from the same cursor under the same checks (deadline, cancellation, job ceiling). **On unpark** it marks one worker to retire, and the next worker to finish a source returns instead of taking another.
- **The bound.** Scrapes that are started, not finished and not parked number at most `concurrency`, plus the scrapes unparked since a worker last retired. Scrapes started and not finished number at most the selected sources.
- **The worker that started a scrape keeps awaiting it**, so the deadline race, the abort at the deadline, the result slot, `collected`, the progress report and the sink are unchanged (`jobs.service.ts:1058-1083`). A scrape aborted at the deadline while parked is unparked by its waiter's drop.
- **Multi-location mode.** The watcher is passed to each location's scrape (`scrapeSiteAcrossLocations`), so a source parks and resumes per location.
- **The setting.** `EVER_JOBS_FANOUT_PARK_AFTER_MS`, default 250. 0 turns parking off, and the fan-out is then today's. The polite default spaces starts on one host 100 ms apart, so a source pacing its own host stays under the threshold.
- **Logging.** When a search parked any scrape, one line at the end gives how many scrapes were parked and the most parked at once. No new metric.
- The fan-out stays one worker pool with one cursor. `selectedScrapers`, the result order, the circuit breaker and the diagnostics are not touched.

### 5.3 Operator docs

- `docs/CRAWL_POLICY.md` §12: the paragraph on what is left before `respect` drops the starvation item, and the Crawl-delay paragraph says a paced host no longer delays other sources, while its own sources still take (N − 1) × delay.
- The search docs' fan-out section and `.env.example`: `EVER_JOBS_FANOUT_PARK_AFTER_MS`, and that `EVER_JOBS_SEARCH_CONCURRENCY` bounds working scrapes, not waiting ones.
- `docs/upstream-review/deviations.md`: rows for `host-limiter.ts`, `types.ts`, `http-client.ts` and `jobs.service.ts`.

## 6. Test plan

| # | Contract | Test | File |
| --- | --- | --- | --- |
| T1 | §5.1 | A waiter granted at once reports no queueing; a queued one reports queued, then left on grant, then released; a waiter dropped by abort, by `maxWaitMs` and by a cool-down each reports left once; no watcher, no calls | `packages/common/__tests__/crawl-host-limiter.spec.ts` |
| T2 | §5.1 | Grant order and grant times for a paced bucket are identical with and without a watcher (injected clock) | same |
| T3 | §5.1 | A request through `HttpClient` inside a scrape context reaches the context's watcher, for the request and for its robots.txt fetch; `BrowserPool.navigate` does too | `packages/common/__tests__/http-client-crawl-policy.spec.ts`, the browser pool's spec |
| T4 | §5.2 parked | 20 sources on one paced bucket, then 10 on their own, concurrency 4: the 10 start before the paced bucket's fifth grant; results are in selection order; with `EVER_JOBS_FANOUT_PARK_AFTER_MS=0` the 10 start only after the paced sources free workers | `apps/api/src/jobs/__tests__/jobs.service.fanout-fairness.spec.ts` (new) |
| T5 | §5.2 rule | A scrape with two parallel requests, one granted and one queued, is not parked; it parks when both are queued, and unparks when one is granted | same |
| T6 | §5.2 bound | Through T4's run, scrapes started, unfinished and not parked never exceed concurrency plus the paced bucket's `maxConcurrentPerHost`; the pool ends with no worker left and none retired twice | same |
| T7 | §5.2 stops | With sources parked: the deadline aborts them, counts them as aborted and starts no source after it; a cancelled caller starts no further source; the job ceiling starts no further source; each fan-out resolves | same |
| T8 | §2 acceptance | The Task 7 measurement re-run (`EVER_JOBS_MEASURE_CRAWL_DELAY=1`, d = 1 s and d = 0.1 s), unchanged but for added assertions. With the delay: the after-block sources' latest finish is at most the larger of 1.25 × the no-delay run's and that plus 1 s (1.25 s measured without, so 2.25 s; it was 122.55 s); the first after-block start is under 5 s (it was 117.41 s); the 181 sources take at least (N − 1) × d and the whole fan-out at most 190 s at d = 1 s (180.47 s measured). With parking off the test reproduces the Task 7 numbers. Numbers to `docs/log.md` | `apps/api/src/jobs/__tests__/jobs.service.crawl-delay-fanout.spec.ts` |
| T9 | §5.2 multi-location | A paced source with three locations parks and resumes per location, and a second source runs meanwhile | `apps/api/src/jobs/__tests__/jobs.service.multi-location.spec.ts` |
| T10 | all | `npm run test:core -- --maxWorkers=4`, the type check, `npm run test:scripts`, `npm run lint:docs`, and CI's plugin shards | CI |

No test requests a real site, and `EVER_JOBS_E2E` stays unset.

## 7. Risks the owner should weigh

- **Memory.** Spec 5026 made peak memory O(concurrency). With B2 it is O(concurrency) for working scrapes plus one parked scrape per waiting source. A parked scrape that has sent nothing holds its input and a promise. One parked between pages holds the pages it has. In the model at most 244 scrapes were started and unfinished at once, 64 of them working.
- **The job ceiling.** `EVER_JOBS_MAX_JOBS_PER_SEARCH` stops new starts; sources already started finish. Parked sources are started, so the overshoot past the ceiling can be larger than `concurrency × resultsWanted`.
- **A short excess over `concurrency`.** A resumed scrape works beside the others until one worker retires.
- **The model is not a measurement.** The figures in §4.2 come from a what-if script, and the catalogue row assumes 2 s per source. T8 is the check.

## 8. Owner decisions

- **Q-147** (`docs/questions.md`), decided 2026-12-05: D. The measurement showed starvation, so this spec follows.
- **Q-148** (`docs/questions.md`, open): which option, and the three settings that come with B2. The text below is the row as filed.
- Still the owner's after this spec: turning `respect` on in the deployment, and the deadline value there.

### Proposed text for Q-148

> ## Q-148 — How the fan-out stays fair when one host bucket is slow (Spec 10008)
>
> **Context:** Spec 10007 Task 7 measured the fan-out under `Crawl-delay: 1` on a host shared by 181 sources: the block held all 64 workers, the first source after it started at 117.41 s, and the sources after it finished 98 times later than without the delay (`docs/log.md`, 2026-12-05). Q-147 D asked for fairness in the fan-out before `respect` is turned on. Research on 2026-12-05 (code read at `7b3f2130`, no site requested): plugin metadata names no host and no backend, so `JobsService` cannot tell before a source starts which bucket it will use. 784 company plugins delegate to an ATS inside `scrape()`; 644 of them reach four shared hosts (Ashby 220, SmartRecruiters 217, Lever 181, Greenhouse 26), knowable only by scanning source. The limiter knows at run time which requests wait and which hold a slot. A what-if model of the pool (Spec 10008 §4.2) compared the options.
>
> **Options:**
>
> - **A. Round-robin dispatch by host group.** Needs a group map. Does not fix it: the paced host's waiters still fill the pool, later (others finish at up to 135 s in the model against 50 s).
> - **B1. A cap on the workers one group may hold, the rest deferred.** Fixes it for groups it knows. Needs the map: a field on 784 upstream plugin files, a generated map of the four ATS hosts with a freshness check, or a map learned per process that still starves after each restart.
> - **B2. A source whose requests only wait in a limiter queue gives its worker back** after 250 ms, and a worker retires when it is granted. Needs no map and covers every bucket, cool-downs included. Per-host pacing is untouched. `concurrency` then bounds working scrapes, not started ones.
> - **C. A rotating start offset.** Does not fix it, and varies a deadline's cut only about one search in ten; a per-search shuffle would vary it and changes which sources every stop skips.
> - **D. B2 with a group map on top** (known paced groups first, or a shuffle inside them). Saves about 36 s of whole-fan-out time in the model, for the cost of the map.
>
> **Default:** B2 alone `(default — pending the owner)`, with three settings: the threshold 250 ms as `EVER_JOBS_FANOUT_PARK_AFTER_MS` (0 = off); no ceiling on parked scrapes beyond the number of selected sources; no rotating offset. Acceptance is the Task 7 measurement re-run: the sources after the block finish within the larger of 25 % and 1 s of the no-delay run, and the paced sources still take (N − 1) × d.
>
> **Resolution:** open.
