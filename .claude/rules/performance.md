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
- **Timeouts.** Every external call: connect 3 s, total 12 s, configurable per plugin.
- **Caching.** Default 5-min TTL; per-source override via `getCacheTTL()`. Redis when set,
  in-memory LRU otherwise.
- **Retry.** Exponential backoff w/ jitter; max 3 retries; circuit-break after 5 consecutive
  failures (per source).
  *Since Spec 1690* retries live in `HttpClient`, resolved from the crawl policy (default 2
  on 429/502/503/504, never earlier than `Retry-After`; a `Retry-After` over 60 s gives
  up and cools the whole host bucket; a 429/503 without `Retry-After` waits at least
  `throttleRetryDelayMs` — 5 s, then 10 s — and cools the host bucket just as long).
  Never add a plugin-level retry loop that re-requests a 429 sooner. A scrape aborted
  at the search deadline does not count toward the circuit breaker.
- **Parsing.** Stream HTML through Cheerio when possible; reuse `Turndown` instance.
- **JSON.** Use `JSON.parse` only on validated payloads; prefer `Zod.parse` for shape.
- **Memory.** Bound result-set size per source (`maxResults`), enforce it in the plugin.
