# Spec 10009 — An unreachable robots.txt gets its own reason

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10009 |
| Status       | in progress |
| Area         | Crawl policy (robots.txt), scrape diagnostics, circuit breaker, Softy, SimplifyJobs |
| Last updated | 2026-12-05 |

Q-149 was decided on 2026-12-05: a new reason, `robots_unreachable`, on its own error code, neutral to the circuit breaker; "too costly to evaluate" stays `robots_disallowed` (§7). Figures are labelled **read** (from code or a primary source, with the place) or **inferred**.

## 1. Problem

Under `EVER_JOBS_CRAWL_ROBOTS_TXT=respect` and the default `EVER_JOBS_CRAWL_ROBOTS_UNREACHABLE=disallow`, a request whose origin's robots.txt cannot be fetched (5xx, 429, network error) and has no good copy kept is refused (Spec 10007 §4.4). The refusal is thrown as `RobotsDisallowedError` with code `ERR_CRAWL_ROBOTS_DISALLOWED`, the same as a real `Disallow` rule (read: `packages/common/src/http/crawl/errors.ts:46-58`, thrown at `packages/common/src/http/http-client.ts:1435` and `packages/common/src/browser/browser-pool.ts:667`). Only the message differs. So the source is reported with reason `robots_disallowed`, in the per-source rows, `problemSources`, `by_reason` and the scraper metric.

That reason now means "the site asked us not to" to every consumer:

- **Assay warns, not alarms, on it.** Assay commit `f780c4c` added `robots_disallowed` to `STALE_WARN_REASONS`, because with `respect` on the five big boards report it on every full sync by design (read: `assay/packages/triggers/src/ingest/run-sync.ts:485-493`). Its comment names this gap: a robots.txt unreachable for days, a site outage, is a warning too, and telling the causes apart "needs a separate reason". Assay's `problemSources` carries `{site, reason}` only (read: `assay/packages/jobs-api/src/stream.ts:135-148`), so it cannot see the detail text.
- **The breaker does not see it.** Every robots refusal is neutral (Spec 10007 §4.1), so `/api/sources/health` shows such a source `closed`, idle.
- **The metric cannot split it.** The status label is `robots_disallowed` for both (read: `apps/api/src/jobs/jobs.service.ts:1781-1784`).

Outside practice keeps the two apart (read 2026-12-05):

- **RFC 9309** defines "unreachable" (5xx, network) as its own state, a complete disallow for the time being, distinct from rules that disallow a path (https://www.rfc-editor.org/rfc/rfc9309.html, §2.3.1.4).
- **Google** reports "Blocked by robots.txt" in the page indexing report, and a robots.txt fetch failure under Crawl Stats, Host status, beside DNS resolution and server connectivity, as an availability problem (https://support.google.com/webmasters/answer/7440203, https://support.google.com/webmasters/answer/9679690). Its crawler gives a 5xx or 429 robots.txt a time-limited behaviour a disallow lacks: 12 h stopped, then the last good copy up to 30 days (https://developers.google.com/search/docs/crawling-indexing/robots/robots_txt).
- **Scrapy** counts `robotstxt/forbidden` for a denial (logged at debug) apart from `robotstxt/exception_count/<type>` for a failed download (logged at error) (`scrapy/downloadermiddlewares/robotstxt.py`, master).
- **Crawlee** turns a 5xx into a plain disallow-all and logs nothing, and loses the difference (`packages/utils/src/internals/robots.ts`, master).

Spec 10007 shipped in `v0.2.0` (2026-12-05), but the deployment keeps robots checks off until a release carries this spec (Q-150), so no consumer sees an unreachable robots.txt reported as `robots_disallowed` from the crawl policy. One source changes for production: SimplifyJobs checks its feed host's robots.txt in every mode, `off` included, and that check is in `v0.1.0` (read: `git tag --contains 9771f078`). Today it reports an unreachable robots.txt as `fetch_error`, which the breaker records as a success, since it resolves empty with a reason outside `BREAKER_REFUSAL_REASONS`; after this spec it reports `robots_unreachable`, which is neutral (§5.5). Assay alarms on both reasons, so its alarm does not change (read: `run-sync.ts:557`).

## 2. Goal

A source refused because its robots.txt is unreachable reports `robots_unreachable`, everywhere `robots_disallowed` is reported today, so a consumer can treat an outage as an outage. Everything else about the refusal stays as Spec 10007 built it.

## 3. Scope

1. A new error, `RobotsUnreachableError` (code `ERR_CRAWL_ROBOTS_UNREACHABLE`), thrown at the two refusal sites when the decision's refusal is an unreachable one.
2. A new reason, `robots_unreachable`, mapped from that code, actionable, a refusal, neutral to the breaker.
3. Softy and SimplifyJobs, which detect robots refusals themselves, report it.
4. Docs, the API changelog, a deviations row, Q-149.

## 4. Non-goals

- **"Too costly to evaluate" stays `robots_disallowed`.** The same file and URL refuse on every run and the file is cached 24 h, so it is a property of the site's file, like a rule, not an outage (read: `robots.ts:115,396`). As an alarming reason it would fail Assay's full sync on every run, the problem `f780c4c` fixed.
- **No change to robots.txt behaviour.** The refusal, the 5-minute retry (`errorTtlMs`), the last good copy up to 30 days and the 4xx allow-all are as Spec 10007 left them.
- **No breaker sample.** §5.3 says why.
- **No `detail` on `problemSources`.** Rejected in §7 (Q-149 option C).
- **No split of 5xx, 429 and network errors into separate reasons.** The detail text keeps the cause (`unreachable (HTTP 503)`, `unreachable (network error)`); one reason is enough for an alarm.
- **Assay's changes** (a hint line, its "known gap" comment and spec table) are Assay's; Assay alarms on an unknown reason already, so it needs no code change (read: `run-sync.ts:557`).

## 5. Contracts

### 5.1 The error

`packages/common/src/http/crawl/errors.ts` gains

```ts
export class RobotsUnreachableError extends CrawlPolicyError {
  readonly code = 'ERR_CRAWL_ROBOTS_UNREACHABLE';
  constructor(readonly url: string, readonly refusal: string) { … }
}
```

a sibling of `RobotsDisallowedError`, not a subclass: its `code` is a literal type, and no code outside the tests tests `instanceof RobotsDisallowedError` (read: a grep of `packages` and `apps` source). Its message keeps today's wording, `robots.txt unreachable (HTTP 503); refused <url> by EVER_JOBS_CRAWL_ROBOTS_UNREACHABLE=disallow`, so logs and `per_source.detail` read as before.

The decision says which: `RobotsTxtCache.decide` sets `refusal` to `unreachable (<why>)` for an unreachable file (read: `robots.ts:384`, the cold case and the 30-day cut) and to `too costly to evaluate` for a costly one (`robots.ts:396`). A small helper, `robotsRefusalError(url, refusal)`, exported beside the errors, returns `RobotsUnreachableError` when `refusal` starts with `unreachable` and `RobotsDisallowedError` otherwise. `http-client.ts:1435` and `browser-pool.ts:667` call it. `RobotsDecision` gains no field: a typed `kind` would be cleaner, but the refusal string is set in one function and the helper is its only reader (inferred; revisit if a third caller appears).

### 5.2 The reason

In `packages/models/src/dtos/scrape-diagnostics.dto.ts`:

- `ScrapeReason` gains `'robots_unreachable'`, documented as "the site's robots.txt could not be fetched (5xx, 429, network) and the crawl policy refuses until it can; a site availability problem, not a rule".
- `CRAWL_ERROR_SCRAPE_REASONS` maps `ERR_CRAWL_ROBOTS_UNREACHABLE` to it. `classifyScrapeError` already walks the `cause` chain by code, so a wrapped error classifies the same way.
- It joins `ACTIONABLE_SCRAPE_REASONS` (returned by `?diagnostics=true`, read by 84 company plugins through the list) and `REFUSAL_SCRAPE_REASONS`, so `isRefusalDiagnostics` and the multi-location stop treat it as they treat `robots_disallowed`: the host refuses everything until `errorTtlMs` passes, so asking for the next location is pointless.
- `refusalFromScrapeError` (`scrape-diagnostics.dto.ts:326`) tests the literal reasons, not the set, and `isPushBackError` and `preferRefusalError` go through it. It returns `robots_unreachable` as it returns `robots_disallowed`. Without that edit an unreachable error would read as no refusal (`HTTP 503`, `network error`: a detail-page walk goes on) or as `fetch_error` (`HTTP 429`, whose detail matches `RATE_LIMIT_TEXT`).
- `isFailedSourceReason` needs no change: it counts any reason outside `ok`, `empty` and `partial` as failed (read: `apps/api/src/jobs/search-completeness.ts:128-131`). Only the comment changes.

### 5.3 The breaker

Neutral, like `robots_disallowed`: `isCircuitNeutralError` and `isRobotsRefusedResult` (`packages/plugin/src/circuit-breaker/circuit-breaker.service.ts:104,164`) match both reasons. `BREAKER_REFUSAL_REASONS` does not gain it.

Why not count it: during the outage nothing is sent to the site either way, and the robots.txt retry is already paced by `errorTtlMs` in the cache, so the breaker adds no politeness. A shared host takes every source behind it down together: five searches inside the 5-minute window would open all 181 Lever breakers though no source request failed (inferred from the defaults, 5 failures, `packages/models/src/interfaces/circuit-breaker.interface.ts:117`), and their rows would then read `circuit_open`, hiding the cause the new reason exists to show. The visibility counting would buy comes from the reason itself: the metric label, `by_reason` and Assay's alarm.

### 5.4 The metric and the wire

- `scrapeOne`'s catch branch labels a thrown `robots_unreachable` with that status, beside `robots_disallowed` (`jobs.service.ts:1781-1784`), and logs it at warn like the other. The resolved path already takes the reason verbatim.
- The wire carries the new string in `per_source[].reason`, `per_source_summary.by_reason`, the NDJSON `end` line's `problemSources[].reason` and the `ever_jobs_scraper_requests_total` `status` label. `ScrapeReason` is not validated on the wire, GraphQL has no reason enum, and the Swagger text joins `ACTIONABLE_SCRAPE_REASONS` at runtime (read: `apps/api/src/jobs/jobs.controller.ts:239-241`).
- Assay's parser accepts any non-blank reason (read: `assay/packages/jobs-api/src/stream.ts:135-148`).

### 5.5 Softy and SimplifyJobs

- **Softy** matches the code exactly (`isRobotsRefusal`, `softy.service.ts:1344-1346`), and `isFatal` treats every other crawl-policy error as fatal (`:1349-1354`). With the new code and no change, an unreachable robots.txt would become a fatal stop with the wrong reason. `isRobotsRefusal` takes both codes, and the sitemap stage's stop reports the reason the error classifies to: `robots_unreachable` or `robots_disallowed` (`SoftyStopReason` gains it; `:105,783,813,849`). The list-page path's warning (`:1298-1301`, `robots.txt disallows <url>`) says which of the two it was.
- **SimplifyJobs** has its own `RobotsUnreachableError` (`simplifyjobs.robots.ts:27-32`), mapped to `fetch_error` (`simplifyjobs.service.ts:371`). It moves to `robots_unreachable`, so the same outage reads the same from every source. Its local error class takes the code `ERR_CRAWL_ROBOTS_UNREACHABLE` like its disallow class takes `ERR_CRAWL_ROBOTS_DISALLOWED` (`simplifyjobs.robots.ts:18`). `allFailedDiagnostics` (`simplifyjobs.service.ts:379`) skips a neutral robots reason so it cannot hide another feed's real failure; it skips both. This is the one change production sees with robots checks off (§1): the breaker takes no sample from it where `fetch_error` recorded a success.

### 5.6 Docs

- `docs/CRAWL_POLICY.md`: §12 (the `respect` table row, the unreachable paragraph, the breaker paragraph and the SimplifyJobs bullet), the error table in §18 (a row for `RobotsUnreachableError`), §20's browser-pool robots row, Softy's table in §21.
- `docs/API_CHANGELOG.md`: an entry for the new wire value, beside Spec 10007's, naming the SimplifyJobs change from `fetch_error` (§1).
- Comments that describe `robots_disallowed` as covering an unreachable file: `errors.ts:42-45`; `scrape-diagnostics.dto.ts:40-44,218,314,342,355,371`; `jobs.service.ts:439,458`; `circuit-breaker.service.ts:155,160,357`; `browser-pool.ts:604`; `sitemap.ts:69,494`; `search-completeness.ts:86-88`; `metrics.service.ts:96-104`.
- `docs/upstream-review/deviations.md`: a row (upstream has no such reason).
- `docs/questions.md`: Q-149 with its resolution.
- `docs/CRAWLER.md` needs nothing: it describes behaviour, not reasons.

## 6. Test plan

| ID | What | Where |
| --- | --- | --- |
| T1 | `robotsRefusalError` returns `RobotsUnreachableError` for `unreachable (HTTP 503)` and `unreachable (network error)`, `RobotsDisallowedError` for `too costly to evaluate` and no refusal; messages unchanged | `packages/common/__tests__/crawl-robots.spec.ts` |
| T2 | `HttpClient` under `respect`: a 503 robots.txt throws `RobotsUnreachableError`; a disallow rule still throws `RobotsDisallowedError`; a costly file still throws `RobotsDisallowedError` | `packages/common/__tests__/http-client-crawl-policy.spec.ts` |
| T3 | The browser pool, in the same three cases as T2 (a 503, a rule, a costly file through `RobotsTxtCache({ maxMatchCost })`), throws the same errors | `packages/common/src/browser/__tests__/browser-navigate.spec.ts` |
| T4 | `classifyScrapeError` maps the new code, directly and through a `cause` chain, to `robots_unreachable`; it is in `ACTIONABLE_SCRAPE_REASONS` and `REFUSAL_SCRAPE_REASONS`; `refusalFromScrapeError` returns it for a 503, a network error and a 429; `preferRefusalError` prefers it over an earlier 5xx | `packages/models/__tests__/scrape-diagnostics-crawl.spec.ts` |
| T5 | The breaker takes no sample from a thrown `RobotsUnreachableError` or an empty `robots_unreachable` result, whatever `countRefusals` says; a half-open probe slot is given back | `packages/plugin/src/circuit-breaker/__tests__/circuit-breaker.refusals.spec.ts` |
| T6 | `scrapeOne` labels a thrown one, and an empty result resolved with it, `robots_unreachable`; a multi-location source stops after it; `isFailedSourceReason('robots_unreachable')` is true | `apps/api/src/jobs/__tests__/jobs.service.crawl.spec.ts`, `jobs.service.multi-location.spec.ts`, `search-completeness.spec.ts` |
| T7 | Softy (sitemap stage, `empty` mode) stops with `robots_unreachable` on an unreachable refusal and `robots_disallowed` on a rule, neither fatal in the wrong way; the other modes fall back to list pages as today | `packages/plugins/source-ats-softy/__tests__/` |
| T8 | SimplifyJobs reports `robots_unreachable` for an unreachable feed-host robots.txt; with two feeds, one unreachable and one failing for real, the real failure's reason wins | `packages/plugins/source-simplifyjobs/__tests__/simplifyjobs.service.spec.ts` |
| T9 | Baseline: `test:core --maxWorkers=4`, `test:scripts`, the type check, `lint:docs`; the plugin shards in CI | CI |

Each test fails before its change and passes after. Three existing assertions flip and are rewritten, not added beside: `http-client-crawl-policy.spec.ts:1668` (a 500 robots.txt, `toBeInstanceOf(RobotsDisallowedError)`), `browser-navigate.spec.ts:414-423`, and `simplifyjobs.service.spec.ts:623` (`fetch_error`).

## 7. Q-149 (decided)

- **A. A new reason, `robots_unreachable`, on a new code.** The wire, the metric and Assay can tell an outage from a rule. About 35 lines of source in 9 files, about 100 lines of tests (inferred). **Chosen.**
- **B. A new code, same reason.** Nothing on the wire or in the metric changes; both key on the reason.
- **C. A `detail` field on `problemSources`.** Assay must match text, which Q-146 rejected as fragile (truncated, enriched, redacted); the `end` line could grow by up to 2,500 × 300 bytes, about 750 KB (inferred).
- **D. Leave it.** Harmless while `respect` is off; once on, a robots.txt down for days on a shared host is only a warning in Assay.

## 8. Risks

- **A new wire value.** Unreleased from the crawl policy, but SimplifyJobs changes for production (§1): `fetch_error` becomes `robots_unreachable`, and the breaker no longer records it as a success. Assay alarms on both, and on unknown reasons by design. A consumer that lists known reasons must add it. The changelog says so.
- **Softy must change in the same commit** as the new code (§5.5), or it misreports.
- **Two refusal reasons to keep in step** in the refusal set, `refusalFromScrapeError`'s literal test, the breaker's two checks, the metric branch and SimplifyJobs' `allFailedDiagnostics`. T4 to T8 cover each place.
- **The refusal string is the switch** between the two errors (§5.1). T1 and T2 pin it; a change to the wording in `robots.ts` fails them.
