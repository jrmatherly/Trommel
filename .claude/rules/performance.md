---
paths:
  - "apps/**"
  - "packages/**"
---

# Performance mandates

`AGENTS.md` §6 points here.

- **Concurrency.** Use `p-limit` or `Promise.allSettled` w/ a configured limit per source.
  *Since Spec 1690* every request through `HttpClient` is also paced by the process-wide
  **per-host limiter** (default 4 in flight and ≥ 100 ms between starts per host; bulk
  ATS APIs higher) — do not add sleeps for politeness. Declare site-specific pacing in
  `@SourcePlugin({ crawl })`, and fetch detail pages of fragile sites **sequentially**
  rather than fanning out hundreds of requests.
- **Timeouts.** `HttpClient` applies one total timeout per request: 60 s unless the client is built with a `timeout` option (in seconds). A `timeout` on one call (in milliseconds) overrides it, and a per-host gate can replace a search caller's timeout with the default. There is no separate connect timeout. The owner kept 60 s (Q-133 in `docs/questions.md`); it is revisited once the concurrent-search limit is measured.
- **Caching.** One TTL for every source, `cache.expirySec`, 3600 s by default. Redis when a Redis URL is set, in-memory otherwise. There is no per-source override.
- **Retry.** Exponential backoff w/ jitter; max 3 retries; circuit-break after 5 consecutive
  failures (per source).
  *Since Spec 1690* retries live in `HttpClient`, resolved from the crawl policy (default 2
  on 429/502/503/504, never earlier than `Retry-After`; a `Retry-After` over 60 s gives
  up and cools the whole host bucket; a 429/503 without `Retry-After` waits at least
  `throttleRetryDelayMs` — 5 s, then 10 s — and cools the host bucket just as long).
  Never add a plugin-level retry loop that re-requests a 429 sooner. A scrape aborted
  at the search deadline does not count toward the circuit breaker.
- **Parsing.** Stream HTML through Cheerio when possible; reuse `Turndown` instance.
- **JSON.** Request DTOs are validated with `class-validator`. `zod` is used for the canonical job schema (`packages/models/src/schemas/`). Parse an external payload defensively before reading fields.
- **Memory.** Bound result-set size per source (`maxResults`), enforce it in the plugin.
