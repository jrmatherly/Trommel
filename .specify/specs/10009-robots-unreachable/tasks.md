# Tasks: 10009 — An unreachable robots.txt gets its own reason

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10009 |
| Status       | in progress |
| Last updated | 2026-12-05 |

- [x] Task 1: The spec folder, Q-149 decided in `docs/questions.md`, the index row and the log entry (§7)
- [x] Task 2: `RobotsUnreachableError` (`ERR_CRAWL_ROBOTS_UNREACHABLE`) and `robotsRefusalError`, called at the `HttpClient` and `BrowserPool` throw sites; messages unchanged (§5.1; T1 to T3). Committed with Task 3
- [x] Task 3: The `robots_unreachable` reason: the code map, `ACTIONABLE_SCRAPE_REASONS`, `REFUSAL_SCRAPE_REASONS`, `refusalFromScrapeError`'s literal test, the breaker's two neutral checks, `scrapeOne`'s metric branch, Softy's robots check, stop reason and warning, SimplifyJobs' mapping and `allFailedDiagnostics`, the comments §5.6 lists; the three flipped assertions rewritten (§5.2 to §5.6; T4 to T8)
- [ ] Task 4: `docs/CRAWL_POLICY.md` §12, §18, §20 and §21, `docs/API_CHANGELOG.md` (with the SimplifyJobs change), the deviations row (§5.6)
- [ ] Task 5: Whole-change review on a second model, the baseline (T9)
- [ ] Task 6: Owner steps: push, CI green, the Assay session told of `robots_unreachable`; spec done. Then the release tag, and the home-cluster session turns `respect` on with the Q-150 settings
