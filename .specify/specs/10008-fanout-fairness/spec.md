# Spec 10008 — Fairness in the search fan-out

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10008 |
| Status       | in progress |
| Area         | Search fan-out (`JobsService`), per-host limiter, robots.txt cache, scrape context |
| Last updated | 2026-12-05 |

Q-148 was decided on 2026-12-05: B2 revised, on by default, 250 ms, a cap of 5 × concurrency (§8). §4 keeps the options as they were weighed; §5 to §7 are the build contract.

Every figure below is labelled. **Measured** means a run of the real fan-out against loopback stubs. **Model** means a what-if script in virtual time. **Inferred** means read from the code or worked out from a measured figure, and not run.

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

The same shape appears without robots.txt. A prototype run measured it (§4.3, run 4a): with every stub answering in 500 ms and no Crawl-delay, the 181 sources queue on their host's 12-slot cap and the sources after the block finish at 10.45 s. A bucket cooling down after a 429 (`host-limiter.ts:265-280`) does the same (inferred).

## 2. Scope

1. **A source whose requests only wait no longer holds a fan-out worker**, up to a hard limit on live scrapes (§5.1 to §5.3). This is the default of §4.5; Q-148 decides it.
2. **The wait on another source's robots.txt fetch counts as waiting** (§5.2). It is the same starvation, and it happens only in `respect` mode, the mode this spec exists for.
3. **A disconnected caller aborts the parked scrapes** (§5.3).
4. **The Task 7 measurement re-run as the acceptance check**, with the pass bound of §6 T11.
5. **The operator docs say what changed**: `docs/CRAWL_POLICY.md` §12 (what is left before `respect`), the fan-out section of the search docs, `.env.example` for the two new settings.
6. A row in `docs/upstream-review/deviations.md` for every changed upstream file.

## 3. Non-goals

- **Per-host politeness.** `maxConcurrentPerHost`, `minIntervalMs`, Crawl-delay, cool-downs and first-in-first-out order per bucket do not change, and the limiter's code path for a grant is the same with or without a watcher. The 181 sources on a `Crawl-delay: 1` host still take 180 s (measured: 180.31 s without parking, 180.29 s with).

  What does change is when requests arrive at a bucket. Today at most 64 sources of a block are in its queue at a time. With parking the whole block enqueues within about a second. For one search with `maxQueueWaitMs` 0 (the default) the grants then fall at the same times in the same order. In two cases they do not, and §7 lists both: an operator `maxQueueWaitMs` above 0, and two searches running at once.
- **Turning `respect` on.** It stays off in the deployment until this spec lands (Spec 10007 §3), and stays the owner's call after it.
- **The fan-out deadline.** `EVER_JOBS_FANOUT_DEADLINE_MS` stays a deployment setting sized from the measurement (Spec 10007 §4.2), at or under Assay's D19 ceiling of about 420 s.
- **Refusing queued requests early.** `maxQueueWaitMs` would free the workers by failing the sources that wait, which loses the sources this spec is meant to keep.
- **The retry back-off sleep.** A request that got a 429 or 503 sleeps inside `HttpClient` before its retry (`http-client.ts:1529`) and holds its worker meanwhile. It is not reported as waiting. §7 gives the bound and the reason.
- **The wait between locations.** In multi-location mode a source's worker also sleeps through the location interval (`jobs.service.ts:838-843`). That is a different wait and stays as it is.
- **Changing which sources a deadline cuts** (option C). See §4.2.

## 4. Design options

### 4.1 What the fan-out can know, and when

The options differ in what they need to know before a source starts. Read from the code on 2026-12-05:

- **Plugin metadata does not name a host.** `IPluginMetadata` carries `site`, `category`, `isAts`, `companyDomains` (the company's own domain, used for lookup) and `crawl` (`packages/plugin/src/interfaces/plugin-metadata.interface.ts:8-124`). No field names the host a plugin calls or the ATS it delegates to. Where a plugin declares `crawl` (some do, through a constant, such as `source-headhunter`), it sets pacing, never a host or a backend.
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

The "stub" column is Task 7's layout at d = 1 s: the latest finish of the 100 sources after the block. Where it says measured, the figure comes from the prototype runs of §4.3. Where it says model, it comes from a what-if script of the worker pool in virtual time, with the other sources at 100 ms. The "catalogue" column is model only: 1,186 sources, then 181 on the paced host, then 407, with the others assumed to take 2 s each. Options B3 and E were neither modelled nor run.

| Option | Others finish, stub (max) | Others finish, catalogue (model, max) | Needs to know | Fixes the starvation? |
| --- | --- | --- | --- | --- |
| Today, no delay | 1.28 s measured | 50.3 s | — | — |
| Today, with delay | 122.57 s measured | 194 s | — | no |
| A. Interleave by host group | 116 s model | 135 s | the group before the start | no, only later |
| B1. Cap per group, defer the rest | 0.40 s model | 52.0 s | the group before the start | yes, for known groups |
| B2. A waiting source gives its worker back | 1.30 s measured (250 ms threshold) | 51.5 s | nothing | yes, for every bucket, up to the cap on live scrapes |
| B3. Count requests in flight, not scrapes | not run | not run | nothing | yes, but drops the bound on working scrapes |
| C. Rotating start offset | 121 s model | 194 s | nothing | no |
| E. Known shared-ATS groups last | not run | not run | a list of 644 sites | only for those four hosts |

**A. Round-robin dispatch by known host group.** Reorder `selectedScrapers` so the sources of one group are spread through the order.

- Needs the group before the start: K1, K2 or K3.
- It does not fix the problem. Workers reach a paced group's sources faster than the host serves them (in the catalogue model about six a second against one a second), so its waiters still pile up until they hold all 64 workers. The stall comes later and the tail still starves.
- Edge cases: results keep their index, so the response order does not change. A deadline cuts a spread-out set instead of a tail.
- Cost: the reorder is small, the group map is not. Risk: it looks like a fix in a small test and is not one at catalogue size.

**B1. A cap on the workers one group may hold, with the rest deferred.** Before starting a source, the worker looks up its group. If the group already holds its cap of workers (for example 8), the worker puts the source on a deferred list and takes the next. A deferred source starts when its group frees a worker.

- Needs the group before the start. With K3 (a generated map of the four shared ATS hosts) it covers 644 plugins and nothing else. With K2 (learned) it covers any source that used one bucket last time, but the first searches after a restart starve as today. With K1 it needs a new field in 784 upstream plugin files, each a standing deviation.
- Edge cases. Unknown host: its own group, no cap, today's behaviour. A source on several hosts: one group at most, so a wait on its second host is not seen. Multi-location: the cap holds a group's worker for all of a source's locations. Deadline: a source still deferred at the deadline is skipped like any source not started.
- Cost: about 25 lines in the dispatcher, plus the map and what keeps it true. Risk: the cap is one number for every group, and a group whose host is fast is slowed when the cap is under its `maxConcurrentPerHost` (12 or 16 for the ATS hosts).

**B2. A source whose requests only wait gives its worker back.** The limiter tells the fan-out when a scrape has requests waiting and none holding a slot. After a threshold the fan-out counts that scrape as parked and lets another source start in its place. The scrape itself never stops or restarts: its request keeps its place in the bucket's queue. A hard limit on scrapes started and not finished bounds how far this goes.

- Needs to know nothing before the start. It uses what the limiter already tracks.
- Edge cases. Unknown host: covered, it is a bucket like any other. Several hosts: covered, the rule is per request. A plugin that runs requests in parallel: parked only while none of them holds a slot. A paging source: parks and resumes once per page that queues. Multi-location: each location's scrape parks and resumes on its own; the worker still waits through the location interval. Deadline: parked scrapes are aborted and reported as timed out, and the pool resolves (checked in the prototype). Cool-downs: a bucket cooling after a 429 parks its waiters too (inferred). A delegating company plugin: its backend's requests run in the company's context, so the company's scrape is the one that parks.
- Cost, from the prototype: the limiter events, one field in the scrape context, per-scrape counters and about 75 lines in the pool (the first draft of this spec guessed 30). Risk: `concurrency` no longer bounds the scrapes that have started, only the ones doing work (§7).
- It triggers on any saturated shared bucket, not only a paced one. §4.4 says what that changes with `respect` off.

**B3. Count requests in flight, not scrapes.** Every selected source starts (or starts under a cap of its own), and one global semaphore of `concurrency` bounds the requests in flight. A request takes a global slot only after its host bucket grants it, so a request waiting on a host holds nothing global. This is how Bottleneck's `chain()` composes a per-host limiter with a global one.

- Needs to know nothing before the start, and has no threshold and no park state: it is simpler than B2.
- `concurrency` then bounds network requests only. Parsing, browser pages and whatever a plugin does between requests are unbounded by it, which undoes the bound Spec 5026 put on working scrapes. Started scrapes need a cap of their own, as in B2.
- It changes `HttpClient` and `BrowserPool` for every request, not only the fan-out, and other callers of the client (the analyze route, the CLI) would need to opt out or share the semaphore.

**C. A rotating start offset.** Start the cursor at a different index each search so a deadline does not cut the same tail every run.

- It does not touch the starvation. It also does not do what Q-147 hoped: the sources of a paced host queue in dispatch order, and a new global start changes their order only when it lands inside their block (181 of 1,774 positions, about one search in ten). The same tail is cut otherwise. Changing the order inside a group needs the group (K1 to K3), or a per-search shuffle of the whole order.
- With the deadline sized from the measurement, no tail is cut in a normal run, so C would only matter when the deadline is too short for the catalogue.

**E. Dispatch the known shared-ATS groups last.** A generated list names the 644 sites that delegate to Ashby, SmartRecruiters, Lever and Greenhouse (K3). The fan-out moves them to the end of the dispatch order, so every other source has started before the first of them takes a worker.

- Cost: about 15 lines in `selectedScrapers`' ordering, the generated list, and a script test that fails when the list is stale. No change to the limiter or the pool.
- It fixes the case that was measured: nothing waits behind the Lever block because nothing is behind it. The whole fan-out still ends when the paced host does.
- It does not cover a cool-down, a host that is not on the list, or a per-tenant host that turns slow. The four groups also sit behind one another: if Lever is paced, the Ashby and SmartRecruiters sources dispatched after it wait as the catalogue does today (inferred).
- It changes the dispatch order, so it changes which sources a deadline or the job ceiling skips: the ATS-backed company plugins become the tail that is cut.

**D. Combinations.**

- B2 alone: the default of §4.5.
- E first, B2 later: E is a day's work and closes the measured case, so `respect` could be turned on with only E if the owner accepts its gaps.
- B1 with K3, then B2 for the rest: two mechanisms where B2 already covers the first one's cases.
- B2 with E's order: the whole fan-out ends when the paced host does (180 s) instead of 180 s after the cursor reaches the block (216 s in the catalogue model). It needs the list for a 36 s gain, and both fit the D19 ceiling.
- B2 with a per-search shuffle (C done properly): spreads a deadline's cut across the catalogue. It changes which sources every deadline and job-ceiling stop skips, in every mode, and several tests assert that order.

### 4.3 What the B2 prototype measured

A throwaway prototype of B2 ran in Task 7's harness on 2026-12-05 (branch `worktree-agent-afaea62423d477143`, commit `030afc38`). It is a reference for the numbers and is not to be merged: it has the three-event limiter contract and the spawn-and-retire ledger that §5 replaces, and no cap on live scrapes. The existing suites passed with parking on. All figures in this section are measured, one run each, on one machine.

"Started" is the peak count of scrapes started and not finished. The harness reports 65 for it with parking off at 64 workers, so read the counts as one high.

**The Task 7 layout, d = 1 s** (64 workers, 181 sources on the paced origin, 100 before, 100 after, 50 ms answers):

| Parking | After-block finish p50 / max | First after-block start | The 181, first to last | Peak started / working / parked |
| --- | --- | --- | --- | --- |
| off | 120.88 / 122.57 s | 117.42 s | 180.31 s | 65 / 65 / 0 |
| 250 ms | 1.16 / 1.30 s | 0.82 s | 180.29 s | 245 / 65 / 180 |
| no delay, off | 1.15 / 1.28 s | 0.79 s | 0.95 s | 65 / 65 / 0 |

**The threshold, d = 0.1 s.** "No-delay pass" is the same run with the Crawl-delay removed, which shows what the threshold does to a healthy search.

| Threshold | After-block max, with delay | No-delay pass: parks (most at once) | No-delay pass: peak started |
| --- | --- | --- | --- |
| off | 13.87 s | 0 | 65 |
| 50 ms | 0.74 s | 169 (121) | 185 |
| 100 ms | 0.85 s | 141 (85) | 149 |
| 250 ms | 1.30 s | 38 (6) | 70 |
| 500 ms | 1.98 s | 0 | 65 |
| 1000 ms | 3.36 s | 0 | 65 |

T11's bound is 2.25 s, so 1000 ms fails it. At 50 and 100 ms the no-delay pass parks most of the block, because the host's 12-slot cap alone queues a request for longer than that. 250 ms is the lowest value tried that fixes the delay case and parks little without one. 500 ms also passes and parks nothing in the no-delay pass, at 0.7 s more for the sources after the block.

**Run 4a: slow answers, no Crawl-delay.** Every stub answers in 500 ms.

| Parking | After-block finish p50 / max | First after-block start | Peak started / working / parked |
| --- | --- | --- | --- |
| off | 9.43 / 10.45 s | 6.83 s | 65 / 65 / 0 |
| 250 ms | 3.98 / 5.00 s | 2.67 s | 209 / 65 / 145 |

**Run 4b: the 200 other sources on one shared origin that paces itself** (1 in flight, 1 s apart), the 181 at d = 0.1 s.

| Parking | First after-block start | All 181 done | Whole fan-out | Peak started / working / parked |
| --- | --- | --- | --- | --- |
| off | 53.78 s | 55.40 s | 200.27 s | 65 / 65 / 0 |
| 250 ms | 1.10 s | 18.64 s | 200.32 s | 370 / 66 / 367 |

370 of the 381 sources were live at once. Nothing but the number of selected sources bounded it, which is why §5.3 adds a cap.

**Not measured.** Memory: the resident and heap figures Jest reports moved by less than their own noise between runs and are not usable. The count of scrapes started and not finished is the proxy. Real hosts: stub answer times stand in for them, as in Spec 10007. The revised design of §5 (four events, the derived rule, the cap, the robots.txt wait): T11 measures it.

### 4.4 What B2 changes for a caller and an operator

Nothing on the wire. Results, per-source rows, completeness and metrics keep their shape and order. A search with a paced host returns its other sources' results at about the same time as without the pacing (1.30 s against 1.28 s measured), and the whole fan-out still ends when the paced host's last source does.

With parking on, three things change even while `respect` is off, because a saturated shared bucket parks its waiters whatever saturated it:

- **The fan-out gets faster when a shared host is slow.** In run 4a the sources after the block finished at 5.00 s instead of 10.45 s.
- **More scrapes are live at once.** 209 in run 4a against 65. At 250 ms a healthy search parks little (38 parks, 6 at once, peak 70).
- **The job ceiling overshoots further.** `EVER_JOBS_MAX_JOBS_PER_SEARCH` stops new starts and lets started sources finish. Parked sources are started (§7).

### 4.5 Recommended default

**B2 revised, on by default (decided by the owner, Q-148, 2026-12-05).** B2 as §4.2 describes it, with what the prototype, an adversarial review and a security review of the prototype changed:

1. **Four limiter events** (queued, granted, dropped, released), with every grant reported, so the pool can tell a scrape that holds a slot from one that only waits (§5.1).
2. **One derived rule for the pool** in place of a ledger of workers started and retired (§5.3).
3. **A hard cap on scrapes started and not finished**: `EVER_JOBS_FANOUT_MAX_STARTED`, default 5 × concurrency (320 at 64), never above `MAX_SEARCH_CONCURRENCY` (512, `jobs.service.ts:188`).
4. **Threshold 250 ms**: `EVER_JOBS_FANOUT_PARK_AFTER_MS`, 0 turns parking off.
5. **A disconnected caller aborts the parked scrapes.**
6. **The wait on a joined robots.txt fetch is reported as waiting** (§5.2).

Why B2 and not another:

- It is the only option that fixes the starvation with no knowledge of hosts and keeps `concurrency` as the bound on working scrapes. It holds for all 1,774 sources from the first search after a start, and for cool-downs as well as Crawl-delay.
- The knowledge A and B1 need is not in the metadata. Getting it means a field on 784 upstream files, a generated map with a freshness check, or a learned map with a cold start that still starves.
- A does not fix the problem, and C neither fixes it nor varies the cut.
- B3 is simpler but gives up Spec 5026's bound on working scrapes and reaches into every request of the HTTP client.
- E is the cheap partial. It is the fallback if the owner wants `respect` on before B2 is built, or does not want the pool to gain state.

Why on by default: the problem is not specific to `respect` (run 4a), a default that is off leaves the fix unused until someone finds the setting, and the cap bounds what it can cost. The alternative weighed was off by default with on in the deployment that turns `respect` on, which keeps every `off`-mode search exactly as today; the owner chose on (decision (b) of §8).

What it costs is in §7: more live scrapes, state in the pool that must stay right at every stop, and a cap that brings the starvation back when more sources wait than it allows.

### 4.6 Prior art

Read in December 2026. The sources were checked in part, not line by line.

- **A politeness wait does not hold a global slot** in Apache Nutch (per-host fetch queues), StormCrawler's `FetcherBolt`, Heritrix, Bottleneck's `chain()` and Crawlee 4.0.0 (released 2026-12-03), whose `ThrottlingRequestManager` documents that a throttled domain "idles instead of holding a concurrency slot". They can do it at dispatch because their unit of work is one request whose host is known before it is handed out. Trommel's unit is a source whose host is known only once its code runs (§4.1), which is why B2 has to learn it from the limiter.
- **Scrapy is the counterexample.** Its global `CONCURRENT_REQUESTS` counts requests that wait out a download delay. Since 2.14 its default `DownloaderAwarePriorityQueue` hands out requests for the least busy host first, which is option A's idea with the host known.
- **Every system with a waiting layer caps it**: Nutch's queue depth multiplier, StormCrawler's `max.urls.in.queues`, Bottleneck's `highWater`, Crawlee's `maxThrottledDomains` (100). None leaves it unbounded, which supports the cap of §5.3.
- **There is no standard park threshold.** The others park at once because they know the host. StormCrawler's `SimpleFetcherBolt` has a `max.throttle.sleep` with no recommended default. The 250 ms here rests on §4.3 alone.
- **Crawlee remembers a lowered limit after a back-off** so freed slots do not burst back at a host that just sent a 429. Trommel's limiter already paces a cooled bucket per request, so B2 adds no burst at the host (inferred).

## 5. Contracts

Written for B2 revised, the option Q-148 chose.

### 5.1 The limiter reports each waiter's transitions

- `ScrapeContext` gains one optional field, `queueWatcher`, a `HostQueueWatcher` (`packages/common/src/http/crawl/types.ts:242`); `HostLimiterAcquireOptions` gains `watcher`. `crawlAcquireOptions` passes it from the context in scope into the acquire options, so `HttpClient` requests, the robots.txt fetch and `BrowserPool` navigations are all covered with no change at their call sites.
- `HostLimiter` reports four events per waiter:

  | Event | When | Emitted from |
  | --- | --- | --- |
  | `queued` | the waiter is still in the queue after its first `pump` | `acquire` |
  | `granted` | every grant, one made at once included; it says whether `queued` was reported for this waiter | `grant` |
  | `dropped` | a queued waiter leaves without a slot: abort, expiry, or a cool-down that drops it | `drop` |
  | `released` | a granted slot is given back | the release function |

  The events are emitted from `grant` and `drop`, not from `settle`: `settle` runs for both (`HostLimiter.settle`, called from `grant` and from `drop`) and cannot tell them apart, and a grant made at once happens inside the first `pump`, before `acquire` could report `queued` (every waiter is pushed onto `bucket.queue` in `acquire` and shifted off by `pump` in the same synchronous call), so three events could not track the slots a scrape holds.
- A waiter reports `queued` at most once, then exactly one of `granted` or `dropped`, and `released` exactly once after `granted`. A waiter refused before it is queued (a cool-down longer than it may wait) reports nothing.
- A watcher that throws is caught and logged, so a grant, a drop or a release is never stopped half-way. `released` is reported after the slot is freed and the queue pumped, so a watcher that reacts by acquiring sees the slot free.
- With no watcher the limiter behaves byte for byte as today. The watcher is told nothing about buckets, hosts or other scrapes.
- A watcher changes no grant: the same sequence of `acquire`, `release` and `penalize` calls at the same times yields the same grants with and without one.

### 5.2 A joined robots.txt fetch reports as waiting

In `respect` and `crawl-delay` modes the first source to need an origin's robots.txt fetches it, and every later source awaits that fetch's promise from the cache's `pending` map (`packages/common/src/http/crawl/robots.ts:461-474`). That wait is not in a limiter queue, so §5.1 does not see it, and up to 63 sources of one origin hold their workers for as long as the fetch takes.

- `RobotsTxtCache` reports `queued` to the watcher in scope when a caller starts awaiting another caller's pending fetch, and `dropped` when that promise settles. The caller's own request then goes through the limiter as usual.
- The caller that does the fetch reports through the limiter as any request does.
- A background refresh of a stale entry (`refreshStale`, `robots.ts:483-499`) runs with no watcher: it clears `queueWatcher` from the context it inherits, because the scrape that triggered it does not wait for it, and its limiter events would otherwise count that scrape as waiting or working while it runs, and arrive after it finishes. Any event that still arrives for a finished scrape is ignored (§5.3).

### 5.3 The pool parks a waiting scrape

- **Per-scrape state.** `waiting` (`queued` reported, not yet `granted` or `dropped`), `held` (`granted` minus `released`), and whether it is parked. It is created when the scrape starts and deleted when the scrape finishes. An event for a scrape with no state is ignored.
- **Parked.** A scrape becomes parked once it has had `waiting` ≥ 1 and `held` = 0 for `parkAfterMs` without a break. It stops being parked the moment `held` > 0 or `waiting` = 0.
- **Per-fan-out counts.** `started`, `finished`, `parked`, and from them `working = started − finished − parked`.
- **The one rule.** A source is started only while all of these hold: the cursor has sources left, `working < concurrency`, and `started − finished < maxStarted`. The check runs when a worker is about to take the next source, when a scrape parks, and when a scrape finishes. Each time it starts workers until the rule stops it. There is no count of workers to add or retire: a worker that finds the rule false returns, and a later park or finish starts another.
- **The join.** The fan-out awaits a set of workers that grows while it runs, and resolves when the set is empty and no scrape is unfinished. Every index of `results` is filled or was never started.
- **The bounds.** `started − finished ≤ maxStarted` at all times. `working` can pass `concurrency` only when parked scrapes resume while the pool is full (granted, or between a joined robots.txt fetch and their own request, §7), by at most the number that resumed since the last finish, and no source starts while it is so.
- **Each scrape is still awaited by the worker that started it**, so the deadline race, the abort at the deadline, the result slot, `collected`, the progress report and the sink are unchanged (`jobs.service.ts:1058-1083`). A scrape aborted while parked reports `dropped`, and is counted as timed out as a waiting one is today.
- **Stops.** The deadline, cancellation and the job ceiling are checked before every start, as today, wherever the start comes from.
- **Cancellation.** Today the caller's disconnect is polled only before a start (`jobs.service.ts:982`), which is enough while every started source is working. With parking, sources are in flight that may wait minutes. So the pool also polls at every park, unpark and finish, and on the first poll that reports a disconnect it aborts every parked scrape. Working scrapes run to their end as today. An aborted parked scrape is recorded as not a failure and does not count against its circuit breaker.
- **Multi-location mode.** The watcher is passed to each location's scrape (`scrapeSiteAcrossLocations`), so a source parks and resumes per location.
- **The settings.**

  | Setting | Default | Range | Meaning |
  | --- | --- | --- | --- |
  | `EVER_JOBS_FANOUT_PARK_AFTER_MS` | 250 | 0, or 50 and up; 1 to 49 is raised to 50 and logged, as is a value that is not a number | 0 turns parking off, and the fan-out is then today's |
  | `EVER_JOBS_FANOUT_MAX_STARTED` | 5 × concurrency | concurrency to `MAX_SEARCH_CONCURRENCY` (512) | most scrapes started and not finished; a value outside the range is clamped and logged. From concurrency 103 the default 5 × is clamped to 512, and at concurrency 512 the cap equals concurrency so nothing parks: intended, since the pool is then already at the maximum |

  The polite default spaces starts on one host 100 ms apart, so a source pacing its own host stays under the threshold.
- **Logging.** When a search parked any scrape, one line at the end gives how many scrapes were parked, the most parked at once, the peak of scrapes started and not finished, and whether the cap stopped a start. No new metric.
- The fan-out stays one cursor over `selectedScrapers`. The result order, the circuit breaker and the diagnostics are not touched.

### 5.4 Operator docs

- `docs/CRAWL_POLICY.md` §12: the paragraph on what is left before `respect` drops the starvation item, and the Crawl-delay paragraph says a paced host no longer delays other sources, while its own sources still take (N − 1) × delay.
- The search docs' fan-out section and `.env.example`: the two settings, that `EVER_JOBS_SEARCH_CONCURRENCY` bounds working scrapes and `EVER_JOBS_FANOUT_MAX_STARTED` bounds live ones, and what the cap does when it is reached (§7).
- `docs/upstream-review/deviations.md`: rows for `host-limiter.ts`, `robots.ts`, `types.ts`, `http-client.ts` and `jobs.service.ts`.

## 6. Test plan

| # | Contract | Test | File |
| --- | --- | --- | --- |
| T1 | §5.1 | A waiter granted at once reports `granted` (not queued) then `released`, and no `queued`; a queued one reports `queued`, `granted` (was queued), `released`; a waiter dropped by abort and by `maxWaitMs` each reports `dropped` once and nothing after; a `penalize` that drops many queued waiters reports `dropped` once for each; no watcher, no calls | `packages/common/__tests__/crawl-host-limiter.spec.ts` |
| T2 | §5.1 | The same scripted `acquire`, `release` and `penalize` calls on a paced bucket give identical grant order and times with and without a watcher (injected clock) | same |
| T3 | §5.1, §5.2 | A request through `HttpClient` inside a scrape context reaches the context's watcher, for the request and for its robots.txt fetch; `BrowserPool.navigate` does too; a second caller that joins a pending robots.txt fetch reports `queued`, then `dropped` when it settles; a background refresh of a stale robots.txt reports nothing to the scrape that triggered it; a company plugin that delegates to an ATS backend reports under the company's context | `packages/common/__tests__/crawl-host-limiter.spec.ts`, `packages/common/__tests__/http-client-crawl-policy.spec.ts` ("queue watcher from the scrape context", the §5.2 rows included), `packages/common/src/browser/__tests__/browser-navigate.spec.ts` |
| T4 | §5.3 parked | 20 sources on one bucket paced at 1 s or more, then 10 on their own, concurrency 4, threshold 250 ms: the 10 start before the paced bucket's fifth grant; results are in selection order; with `EVER_JOBS_FANOUT_PARK_AFTER_MS=0` the 10 start only after paced sources free workers | `apps/api/src/jobs/__tests__/jobs.service.fanout-fairness.spec.ts` (new) |
| T5 | §5.3 rule | A scrape with two parallel requests, one granted and one queued, is not parked; it parks when both are queued, and unparks when one is granted. A scrape whose only request is granted at once never parks | same |
| T6 | §5.3 bounds | Through T4's run: `started − finished` never exceeds `maxStarted`; no source starts while `working ≥ concurrency`; every result index is filled; the fan-out resolves with no worker left. With `maxStarted` = concurrency + 2, at most concurrency + 2 scrapes are live at once, the sources behind them wait, and the end-of-search line says the cap stopped a start (every live scrape may be parked, so the parked count itself is not bounded by 2) | same |
| T7 | §5.3 stops | With sources parked: the deadline aborts them, reports them as timed out and starts no source after it; a caller that disconnects has its parked scrapes aborted at the next pool event, not counted as failures, and no further source starts; the job ceiling starts no further source; each fan-out resolves | same |
| T8 | §5.3 state | A source that pages through a paced bucket (5 requests) parks and unparks once per page and the bounds of T6 hold throughout; a limiter or robots event that arrives after its scrape finished changes no count | same |
| T9 | §5.3, §7 | Two searches at once over the same paced bucket: each resolves, each keeps its own counts and bounds, and the bucket's grants stay first in, first out across both | same |
| T10 | §5.3 multi-location | A paced source with three locations parks and resumes per location, and a second source runs meanwhile | `apps/api/src/jobs/__tests__/jobs.service.multi-location.spec.ts` |
| T11 | §2 acceptance | The Task 7 measurement re-run (`EVER_JOBS_MEASURE_CRAWL_DELAY=1`, d = 1 s and d = 0.1 s) with added assertions. The no-delay run is taken twice, parking off and parking on at the defaults. The with-delay run has parking on at the defaults. With the delay: the after-block sources' latest finish is at most 2.25 s at both d = 1 s and d = 0.1 s (the larger of 1.25 × the no-delay figure and that plus 1 s, from 1.25 s; it was 122.55 s, and the prototype reached 1.30 s); the first after-block start is under 5 s (it was 117.41 s); the 181 sources take at least (N − 1) × d and the whole fan-out at most 190 s at d = 1 s (180.47 s measured); the peak of scrapes started and not finished is at most the cap, 320 (the prototype, with no cap, peaked at 245). The no-delay run with parking on finishes its after-block sources within 2.25 s as well. A fourth run, with-delay and parking off, reproduces the Task 7 numbers. Numbers to `docs/log.md` | `apps/api/src/jobs/__tests__/jobs.service.crawl-delay-fanout.spec.ts` |
| T12 | all | `npm run test:core -- --maxWorkers=4`, the type check, `npm run test:scripts`, `npm run lint:docs`, and CI's plugin shards | CI |
| T13 | §5.3 settings and log | `EVER_JOBS_FANOUT_PARK_AFTER_MS`: unset gives 250, 0 turns parking off, 1 to 49 and a non-number give 50 with a warning. `EVER_JOBS_FANOUT_MAX_STARTED`: unset gives 5 × concurrency, at most 512; below concurrency or above 512 is clamped with a warning; at concurrency 512 nothing parks. A search that parked logs one line at its end with the number parked, the most parked at once and the most started at once; one that did not park logs none. T11 reads its peak-started figure from that line | `apps/api/src/jobs/__tests__/jobs.service.fanout-fairness.spec.ts` |

No test requests a real site, and `EVER_JOBS_E2E` stays unset.

## 7. Risks the owner should weigh

- **A joined robots.txt wait does not watch the joiner's own signal.** A scrape aborted while it waits on another caller's robots.txt fetch reports `queued` until that fetch settles, bounded by the fetch's own timeout. Task 5's abort of parked scrapes must expect it to linger that long, or race the join against the caller's signal.
- **A source that joins a robots.txt fetch parks twice.** Under §5.2 it reports `dropped` when the joined fetch settles and `queued` when its own request queues; in between it has nothing queued, so it unparks, counts as working, and needs another `parkAfterMs` to park again. It can briefly push `working` over `concurrency` (§5.3's bound counts it). Once per origin per cache lifetime.
- **More live scrapes.** Spec 5026 made peak memory O(concurrency). With B2 it is O(concurrency) for working scrapes plus one parked scrape per waiting source, up to the cap. The prototype, which had no cap, peaked at 245 live scrapes in the Task 7 layout, 209 with slow answers and no Crawl-delay, and 370 of 381 when the other sources shared one self-paced origin (measured). A parked scrape that has sent nothing holds its input and a promise; one parked between pages holds the pages it has. What that costs in bytes was not measured: Jest's memory figures were not usable (§4.3).
- **The cap brings the starvation back when it is reached.** Once `maxStarted − concurrency` sources are parked (256 at the defaults), no source starts until one finishes, and the sources behind them wait as today. The default is 5 × so that the largest known shared group fits: Ashby's 220, SmartRecruiters' 217 and Lever's 181 all fit under 256 (inferred from the counts in §4.1; only Lever's was run). 4 × (192 parked) would fit Lever only; 512 is the ceiling. This is decision (c).
- **The job ceiling.** `EVER_JOBS_MAX_JOBS_PER_SEARCH` stops new starts; sources already started finish. Parked sources are started, so the overshoot past the ceiling can reach `maxStarted × resultsWanted` instead of `concurrency × resultsWanted`.
- **A short excess over `concurrency`.** A scrape granted while the pool is full works beside the others until one finishes. The prototype showed 66 working against 65 without parking.
- **An operator `maxQueueWaitMs`.** It is 0 by default. With a value above 0, today at most 64 sources of a block queue at once and each waits a short time. With parking the whole block queues within about a second, so the ones deep in the queue wait longer than the limit and are refused with a queue timeout where today they would have succeeded later (inferred). The operator docs say to leave it at 0 or size it for the whole block.
- **Two searches at once.** They share the limiter. Today each search's 64 workers alternate at the front of a paced bucket. With parking the first search enqueues its whole block ahead of the second's, so the second search's sources on that host are served after all of the first's (inferred). Per-host order is still first in, first out. T9 covers that both resolve.
- **Waits the pool cannot see still hold a worker.** The retry back-off sleep (`http-client.ts:1529`): a request that got a 429 or 503 waits at least 5 s before its first retry and 10 s before its second, or the server's `Retry-After` up to 60 s, with 2 retries by default (`defaults.ts:67-80`). So one request can hold a worker for about 15 s without `Retry-After` and up to about 120 s with it. It is not reported as waiting because the request has been sent and answered, the scrape is mid-request and not in a queue, and the same answer cools the bucket, which parks the other waiters on that host. Only the sources that were in flight when the host turned, at most its `maxConcurrentPerHost` (12 or 16 for the ATS hosts), sleep with a worker each. A plugin that sleeps on its own or waits on a slow response also holds its worker; the first is against the plugin rules, and the second is bounded per host by `maxConcurrentPerHost`.
- **Pool state at the stops.** The derived rule removes the ledger that could drift, but the pool now has scrapes in flight that no worker is busy with. T6 to T9 assert the bounds, the stops and the late-event case.
- **The figures are from stubs, one run each.** Stub answer times stand in for real hosts. The catalogue column of §4.2 is a model with 2 s assumed per source. T11 measures the design as built.

## 8. Owner decisions

- **Q-147** (`docs/questions.md`), decided 2026-12-05: D. The measurement showed starvation, so this spec follows.
- **Q-148** (`docs/questions.md`), decided 2026-12-05: (a) B2 revised, (b) on by default, (c) cap 5 × concurrency, (d) 250 ms, each the recommendation below. The row there carries the options A, B1, B2 revised, B3, C, E and D. The four decisions as they were put:
  - **(a) The option.** B2 revised (§4.5), or B3, E, B1, or E now and B2 later.
  - **(b) On or off by default.** Recommended: on at 250 ms. The alternative is off by default and on where `respect` is on. §4.4 lists what changes with `respect` off.
  - **(c) The cap on live scrapes.** Recommended: 5 × concurrency (320 at 64), never above 512. §7 says which host groups fit under it.
  - **(d) The threshold.** Recommended: 250 ms. 500 ms also passes and parks nothing in a healthy search; 1000 ms fails the acceptance bound (§4.3).
- Still the owner's after this spec: turning `respect` on in the deployment, and the deadline value there.
