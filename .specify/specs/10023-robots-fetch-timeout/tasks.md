# Tasks: 10023 — Cap a robots.txt fetch at 10 s

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10023 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 2, Step 1): The spec folder, index and log rows; the line references re-checked at `5a10dd950`
- [ ] Task 2 (Step 2): Tests: the setting's parsing and presets (`crawl-env.spec.ts`); against a loopback server that never answers, refused as `robots_unreachable` within the cap, the slot freed at the cap, cached for the error TTL, a cap above the request timeout yields the request timeout, a cap hit cools the bucket when a cool-down is on, one cap-hit `log` line, `legacy` uncapped (`http-client-robots-fetch-timeout.spec.ts`); the browser's robots fetch timeout (`browser-navigate.spec.ts`). Shown failing on `5a10dd950`
- [ ] Task 3 (Step 3): The setting in `crawl/env.ts`; the cap in `HttpClient.fetchRobotsTxt` and `BrowserPool.fetchRobotsTxt` with its log lines; `docs/CRAWL_POLICY.md`, `.env.example`, `UPGRADE_GUIDE.md`, the deviations row; spec done
