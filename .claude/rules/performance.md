---
paths:
  - "apps/**"
  - "packages/**"
---

# Performance mandates

`AGENTS.md` §6 points here.

- **Concurrency.** Fan out with `Promise.allSettled` and a configured limit per source. The
  search fan-out is bounded by `search.concurrency` and the search gate (8 concurrent
  searches by default); `p-limit` is not a dependency.
  *Since Spec 1690* every request through `HttpClient` is also paced by the process-wide
  **per-host limiter** (default 4 in flight and ≥ 100 ms between starts per host; bulk
  ATS APIs higher) — do not add sleeps for politeness. Declare site-specific pacing in
  `@SourcePlugin({ crawl })`, and fetch detail pages of fragile sites **sequentially**
  rather than fanning out hundreds of requests.
- **Timeouts.** `HttpClient` applies one total timeout per request: 60 s unless the client is built with a `timeout` option (in seconds). A `timeout` on one call (in milliseconds) overrides it, and a per-host gate can replace a search caller's timeout with the default. There is no separate connect timeout. The owner kept 60 s (Q-133 in `docs/questions.md`); it is revisited once the concurrent-search limit is measured.
- **Caching.** One TTL for every source, `cache.expirySec`, 3600 s by default. Redis when a Redis URL is set, in-memory otherwise. There is no per-source override.
- **Retry.** The circuit breaker opens after 5 consecutive failures per source
  (`DEFAULT_CIRCUIT_POLICY`). *Since Spec 1690* retries live in `HttpClient`, resolved from
  the crawl policy (default 2, exponential, on 429/502/503/504, never earlier than `Retry-After`; a `Retry-After` over 60 s gives
  up and cools the whole host bucket; a 429/503 without `Retry-After` waits at least
  `throttleRetryDelayMs` — 5 s, then 10 s — and cools the host bucket just as long).
  Never add a plugin-level retry loop that re-requests a 429 sooner. A scrape aborted
  at the search deadline does not count toward the circuit breaker.
  `EVER_JOBS_CRAWL_PRESET=legacy` is different: 3 linear retries, on 500 as well, with
  `Retry-After` capped at 30 s rather than given up on.
- **Parsing.** Stream HTML through Cheerio when possible; reuse `Turndown` instance.
- **JSON.** Request DTOs are validated with `class-validator`. `zod` is used for the canonical job schema (`packages/models/src/schemas/`). Parse an external payload defensively before reading fields.
- **Memory.** Bound the result set per source to the request's `resultsWanted`, and enforce it in the plugin.
