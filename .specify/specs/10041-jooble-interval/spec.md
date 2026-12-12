# Spec 10041 — Jooble's interval

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10041 |
| Status       | done |
| Area         | `source-jooble`, `packages/models` (`classifyScrapeError`), `packages/plugin` (circuit breaker), `packages/common` (robots.txt fetch), `docs/CRAWL_POLICY.md` |
| Last updated | 2026-12-08 |

Plan 11 Phase 5, decisions K2 and K3 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §6). Line references are **read** at `82071a49e`.

## 1. Problem

Jooble's free plan allows 100 requests a day per key; a daily-quota 429 never recovers by retry. Production runs an interim operator policy (`EVER_JOBS_CRAWL_POLICIES`, 14.5-minute interval, 2 s queue wait, no 429 retry), deployed on 2026-12-08. Measured by home-cluster the same day:
- After each pod restart, Trommel's own robots.txt fetch took Jooble's only slot, so the search was refused (19:15, 19:30, 19:45 UTC).
- With a warm robots cache, page 1 answered 200 with 20 jobs and page 2 was refused (20:00 UTC).
- Without a change to the breaker, refusals count as failures (`refusedEmptyResult`), so Jooble's breaker can open.

## 2. Decisions

- **Manifest.** Jooble declares `crawl: JOOBLE_CRAWL_POLICY` = `{ minIntervalMs: 870_000, maxQueueWaitMs: 2_000, retryStatuses: [502, 503, 504] }`. Plugin manifests apply under every preset but `legacy` (`crawlPluginManifestsEnabled`). It replaces the interim operator entry: home-cluster removes it at the 0.10.0 deploy.
- **robots.txt fetch.** It waits its turn in the bucket but spends no interval (`minIntervalMs`, `jitterMs`, `minGapMs` 0 for that acquire) **only when the page behind it could not wait out the interval**: a queue-wait limit is set and is shorter than the interval. There, spending the interval would turn the page into a refusal. Everywhere else, the default unlimited wait, the fetch still spends the interval, as Spec 1690 §4.7 decided.
- **Breaker.** `classifyScrapeError` prefixes the detail of an `ERR_CRAWL_QUEUE_TIMEOUT` diagnostic with `crawl queue timeout: ` (`CRAWL_QUEUE_TIMEOUT_DETAIL_PREFIX`, `isCrawlQueueTimeoutDiagnostic` in `@ever-jobs/models`). The breaker treats such a result, or such a thrown error, as neutral, as it treats robots refusals: no request was sent. A host cool-down, also `rate_limited`, never carries the prefix and still counts. This applies to every source, but a queue timeout happens only where a queue-wait limit is set (default 0, no limit), so in practice to Jooble and to whatever an operator configured.
- **Page size.** `ResultOnPage` stays 20. Jooble's documentation page answered 403 and web search was unavailable, and the plan forbids a live API request, so whether a larger page is accepted is a Phase L item.
- **Market tag.** The owner confirmed on 2026-12-08 that the key comes from `jooble.org`, so Jooble is tagged US (findings §6: a key works only for its own country's site). Its old `GLOBAL` entry goes; a structural test now fails when a site is tagged twice, because computed `[Site.X]` keys escape TypeScript's duplicate-property check and the later key silently wins.
- **Tests (K3).** Jooble's first suite: the manifest, the request body and the key URL, mapping, the request key over the environment, a refused page 2 keeping page 1's jobs, and the policy on a real client.

## 3. Test plan

Shown failing at `82071a49e` first:
- Jooble declares the manifest;
- a second request on a real client with `JOOBLE_CRAWL_POLICY`, within 14.5 minutes, fails `ERR_CRAWL_QUEUE_TIMEOUT` in under 2.5 s with nothing sent;
- `retryStatuses` alone sends a 429 once (with 429 among the statuses it sends three times);
- robots.txt `respect` with a 870 s interval and a 2 s wait: the robots fetch and the page both go out; with a 5 s interval and no wait limit, the page still waits 5 s after the fetch;
- the breaker stays closed after six queue-timeout results or thrown queue timeouts, and opens after five host cool-downs;
- Jooble runs under a US market and not under DE; no site is tagged twice.

Then `test:core`, the circuit-breaker suites, Jooble's suite, `packages/common`'s HTTP suites, the type check and `lint:docs`. `@ever-jobs/common` and `@ever-jobs/models` change, so the plugin suites are left to CI.

## 4. Records

`docs/CRAWL_POLICY.md` (Jooble's manifest, the robots exemption, the breaker rule), `docs/API_CHANGELOG.md` `[Unreleased]` (the queue-timeout detail prefix), `docs/UPGRADE_GUIDE.md` 0.10.0, deviations rows (Jooble's manifest; the robots exemption and the breaker rule in upstream code), `docs/index.md`, `docs/log.md`.
