# Spec 10023 — Cap a robots.txt fetch at 10 s

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10023 |
| Status       | done |
| Area         | `@ever-jobs/common` (`http/crawl/env.ts`, `http/http-client.ts`, `browser/browser-pool.ts`), docs |
| Last updated | 2026-12-08 (review) |

Plan 9 Phase 2 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)), decision E3. The robots.txt cache comes from Spec 1690 §4.7, the unreachable refusal from Specs 10007 and 10009, robots back-off from Spec 1714 FR-12, the caller-timeout rule from Spec 1715 audit C0. Figures are labelled **read** (from code, with the place, at `5a10dd950`) or **measured**.

## 1. Problem

A robots.txt fetch has no timeout of its own. It goes out with the client's request timeout, 60 s by default (`packages/common/src/http/http-client.ts:1128,1155`, the axios instance default; `:2137` only replaces it when a caller's timeout was gated, read). A host that never answers its robots.txt holds the page request, and with it the search's source, for that full minute. The result is cached as unreachable for only 5 minutes (`packages/common/src/http/crawl/robots.ts:59,535-536`, read), shorter than Assay's 15-minute keyword cadence, so every run pays the minute again. naukri did this on every keyword run until 0.8.0 retired it (Q-159, Spec 10022); any other host that stops answering its robots.txt would do the same.

Browser navigations fetch robots.txt the same way, through a shared `HttpClient` with the same 60 s default (`packages/common/src/browser/browser-pool.ts:735-771`, read).

## 2. Scope

### 2.1 The setting

`EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS`, a `CRAWL_EXTRA_ENV` switch read by `readCrawlPolicyEnv` beside `EVER_JOBS_CRAWL_ROBOTS_BACKOFF` (`packages/common/src/http/crawl/env.ts:141`):

| Value | Meaning |
| --- | --- |
| unset | `10000` under `polite` and `strict`; `0` under `legacy` (no cap, the pre-10023 behaviour; `docs/CRAWL_POLICY.md:164-167`: an unset switch follows the preset) |
| a non-negative integer | the cap in milliseconds; `0` = no cap. Values over the policy integer ceiling are clamped and fractions rounded down, each with a warning, as every other integer setting (`coerceNonNegativeInt`) |
| anything else (`abc`, `-1`, empty after trim) | the preset's default, with a warning in the crawl-policy warnings (`<name>: invalid number "abc" (expected an integer >= 0); using 10000`) |

`crawlRobotsFetchTimeoutMs(env)` reads it (a hand-built config without the field: `0` under `legacy`, else `10000`). An explicit value wins under every preset, `legacy` included.

### 2.2 How it is applied

The robots fetch's axios `timeout` becomes `robotsFetchTimeoutMs(requestTimeoutMs, capMs)`:

- `capMs` 0: the request timeout, unchanged.
- request timeout 0 (none): the cap.
- otherwise: `min(capMs, requestTimeoutMs)`.

The request timeout is the one the fetch uses today: in `HttpClient`, the gated caller timeout when Spec 1715's gate replaced it (`timing.overrideMs`), else the client's own (`timing.seconds × 1000`); in `BrowserPool`, its robots client's axios default. The cap is the fetch's own axios `timeout`, never a `Promise.race` in `robots.ts`: a race would hand the cache an answer while the request kept the host's limiter slot until the full request timeout. With the axios timeout, the request ends at the cap and its `finally` frees the slot.

It applies wherever a robots.txt is fetched: under `robotsTxt: crawl-delay` and `respect`, in `HttpClient` and in `BrowserPool.navigate`. Under `off` nothing is fetched, so the cap does nothing. Under `legacy`, robots.txt is `off` by default and the cap is 0 unless set.

### 2.3 What a cap timeout is

- **To the cache:** a network failure like any other timeout. It is not a local failure (`robots.ts:201-210`), so it is stored as `unreachable` for `EVER_JOBS_CRAWL_ROBOTS_ERROR_TTL_MS` (5 minutes); under `respect` with `EVER_JOBS_CRAWL_ROBOTS_UNREACHABLE=disallow` (the default) every URL on the origin is refused with `RobotsUnreachableError`, reason `robots_unreachable`, until then. A kept good copy still decides (Spec 10007), as for any unreachable refetch.
- **To the limiter:** nothing. A cap hit does not cool the bucket, even when `serverErrorCooldownMs` is on (default 0; `EVER_JOBS_CRAWL_SERVER_ERROR_COOLDOWN_MS`, or a host policy such as Softy's) and robots back-off is on (owner decision in review, 2026-12-08; it replaces the first choice, which cooled the bucket as a timeout of ours). Reason: Softy's builtin policy (`packages/common/src/http/crawl/defaults.ts:178`) is domain-scoped with a 30 s cool-down, so one tenant's robots.txt that answers in 10 to 60 s, which worked before the cap, would cool every `*.softy.pro` tenant, also during a background refresh while a kept good copy still allows pages. The cache's 5-minute unreachable entry already keeps the origin from being fetched again. A timeout at the uncapped request timeout (cap 0, or a cap at or above the request timeout) keeps the pre-10023 behaviour: it applies `serverErrorCooldownMs` (`isServerStruggling`, `http-client.ts:802-816`), and Spec 1715 audit C0's exemption (`isCallersShortTimeout`, `:1815`) still covers one that ends at the caller's own short timeout. `BrowserPool`'s robots fetch never fed a failure to the limiter, and still does not.
- **To the logs:** every robots.txt fetch logs its duration at `debug` (`robots.txt <url> → <status> in <n> ms`, or `robots.txt <url> failed after <n> ms: <message>`). A fetch that ends at the cap logs one line at `log`: `robots.txt <url> did not answer within <cap> ms (EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS); retried after the error TTL` (worded so it holds when a kept good copy still decides). The cache coalesces concurrent fetches of one origin and keeps the result for the error TTL, so this is once per origin per error TTL per process; Phase O counts these lines to find hosts the cap refuses that answered before (a robots.txt slower than 10 s but faster than 60 s).

## 3. Non-goals

- A different error TTL for a cap timeout, or a longer one for repeat offenders.
- A cap on the page request, or on SimplifyJobs' own robots check (its plugin reads its feed host's robots.txt through its own client).
- Retrying a robots.txt fetch.
- Changing the refusal's message or reason.

## 4. Contracts

- `@ever-jobs/common` (`http/crawl/env.ts`, exported through the crawl index): `CRAWL_EXTRA_ENV.ROBOTS_FETCH_TIMEOUT_MS = 'EVER_JOBS_CRAWL_ROBOTS_FETCH_TIMEOUT_MS'`; `CRAWL_ROBOTS_FETCH_TIMEOUT_DEFAULT_MS = 10_000`; `ParsedCrawlPolicyEnv.robotsFetchTimeoutMs?: number`; `crawlRobotsFetchTimeoutMs(env: CrawlPolicyEnvConfig): number`; `robotsFetchTimeoutMs(requestTimeoutMs: number, capMs: number): number`.
- No API or response change: a refusal is the same `robots_unreachable` row it is after a 60 s timeout today, reached sooner.

## 5. Test plan

All against loopback or a fake adapter; no live host.

- `packages/common/__tests__/crawl-env.spec.ts`: unset = 10,000 under `polite` and `strict`, 0 under `legacy`; an explicit value wins under each preset (`legacy` included); `0` is kept; `abc` and `-1` fall back to the preset's default with a warning naming the variable; a hand-built config without the field follows the preset; `robotsFetchTimeoutMs` gives the smaller of the two, the cap when the request timeout is 0, the request timeout when the cap is 0.
- `packages/common/__tests__/http-client-robots-fetch-timeout.spec.ts` (new), a loopback server that accepts the connection and never answers, real timers, a 300 ms cap and a 5 s request timeout under `respect`: the page request is refused as `RobotsUnreachableError` / `robots_unreachable` well before the request timeout; the host's limiter slot is freed within the same bound; a second request inside the error TTL is refused without a second robots.txt request; one past the TTL (an injected cache clock) fetches again; with a cap above the request timeout (5 s cap, 1 s timeout) the fetch ends at the request timeout; a cap hit does not cool the bucket when `EVER_JOBS_CRAWL_SERVER_ERROR_COOLDOWN_MS` is set, whether or not the client's timeout came from a caller, while a timeout at the uncapped request timeout still does; two requests produce one `log`-level cap line; `legacy` with `respect` and no cap waits out the request timeout.
- `packages/common/src/browser/__tests__/browser-navigate.spec.ts`: the robots.txt fetch goes out with `timeout: 10000` by default and with the env value when set.
- The new tests fail on `5a10dd950` (shown in the implementation's report).
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`, the touched `@ever-jobs/common` suites.
