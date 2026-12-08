# Plan: 10023 — Cap a robots.txt fetch at 10 s

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10023 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 2 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10023): cap a robots.txt fetch at 10 s`), with its `docs/index.md` row and `docs/log.md` entry.
2. `fix(common): cap a robots.txt fetch at 10 s`: the setting in `crawl/env.ts`; the cap as the axios `timeout` of `HttpClient.fetchRobotsTxt` and `BrowserPool.fetchRobotsTxt`, with the duration and cap-hit log lines; tests; `docs/CRAWL_POLICY.md` (§3 presets table, §5.2 settings table, §12, the retired-sources note), `.env.example`, `UPGRADE_GUIDE.md` (0.8.0), the deviations row; spec done.

The tests are run against `5a10dd950` before the code is written, to show they fail there, and committed with the code: they import `crawl/env.ts` exports that do not exist before it, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green).

Packages touched: `@ever-jobs/common` only (`http/crawl/env.ts`, `http/http-client.ts`, `browser/browser-pool.ts`).

## Risks

- A robots.txt that answers in 10 to 60 s was answered before and is refused after, for 5 minutes at a time. The cap-hit `log` line names each such host; an operator raises the cap, or sets `0`, for one that matters.
- ~~A cap timeout cools the bucket only when `serverErrorCooldownMs` is on~~ Changed in review (owner, 2026-12-08): a cap timeout never cools the bucket, so a slow tenant robots.txt cannot cool Softy's domain-scoped bucket; the cache's 5-minute unreachable entry is its penalty. A timeout at the uncapped request timeout cools as before.
- `BrowserPool` is changed though plan 9 names only `HttpClient`: both fetch robots.txt into the same cache, and a navigation waiting 60 s for it is the same problem.
