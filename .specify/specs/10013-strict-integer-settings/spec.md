# Spec 10013 — Integer settings refuse a bad value at boot

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10013 |
| Status       | done |
| Area         | API configuration (`apps/api/src/config`) |
| Last updated | 2026-12-06 |

Plan 7 Task C2 ([`docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md`](../../../docs/plans/completed/2026-12-06-plan-7-audit-follow-ups.md)); audit row 3.2, "a setting that fails open when malformed". Figures are labelled **read** (from code, with the place) or **measured**.

## 1. Problem

`configuration.ts` reads integer settings through a local `parseInt(value, fallback)` (`apps/api/src/config/configuration.ts:45`) that returns the fallback for a blank or non-numeric value and otherwise `Number(value)` as is (read). So a typo silently becomes the default, and a negative or fractional value is used: `CACHE_EXPIRY=-5` gives the cache a negative TTL (read: `cache.module.ts:49`). `assertEnv` (`env-check.ts`), which runs before the app starts, checks only three integer settings (read).

## 2. Scope

`assertEnv` refuses, with its existing message form, these settings when set to anything but a whole number in range:

| Setting | Range | Today's default |
| --- | --- | --- |
| `PORT` | 1 to 65535 | 3001 |
| `DEFAULT_RESULTS_WANTED` | 1 to `Number.MAX_SAFE_INTEGER` | 20 |
| `DEFAULT_DISTANCE` | 0 to `Number.MAX_SAFE_INTEGER` | 50 |
| `CACHE_EXPIRY` | 1 to `Number.MAX_SAFE_INTEGER` | 3600 |
| `CACHE_MAX_ITEMS` | 1 to `Number.MAX_SAFE_INTEGER` | 500 |
| `EVER_JOBS_SEARCH_CONCURRENCY` | 1 to `Number.MAX_SAFE_INTEGER` | 64 |

A blank value still means the default. `checkInt` gains a `min` (default 1) and builds its message from it.

The config key `store.maxRows` (`configuration.ts:182`) has no reader and is removed. The variable `EVER_JOBS_STORE_MAX_ROWS` stays: the memory store reads it directly (`packages/plugins/store-memory/src/store-memory.service.ts:82,93`).

## 3. Non-goals

- `EVER_JOBS_SEARCH_CONCURRENCY` above 512 keeps being clamped to `MAX_SEARCH_CONCURRENCY` with a warning (`jobs.service.ts`); only a non-integer or a value below 1 is refused.
- `RETRY_DEFAULT_RETRIES`, `RETRY_DEFAULT_DELAY_MS` and `RETRY_PER_SOURCE`: `packages/common/src/http/crawl/env.ts:452-453,902-908` already validates them, warning and ignoring a bad value by design, like every crawl setting.
- The other crawl settings, which warn and fall back by design.

## 4. Deployment

A value that fails stops the API at boot with every problem listed, as the existing checks do. Measured 2026-12-06: the home-cluster HelmRelease sets none of these six, and the image's `PORT=3001` and the compose defaults are in range.

## 5. Test plan

For each row: the bottom of the range passes, one below it fails, `1.5` fails, `abc` fails, and the message names the row's own bottom (`from 0 to` for `DEFAULT_DISTANCE`). `EVER_JOBS_SEARCH_CONCURRENCY=1000` passes (the clamp handles it). Existing `checkInt` messages are unchanged. Tests fail before the change, then pass; `test:core` stays green.
