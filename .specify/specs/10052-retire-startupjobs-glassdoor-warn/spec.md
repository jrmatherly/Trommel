# Spec 10052 — retire StartupJobs; Glassdoor's challenge warn at debug

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10052 |
| Status       | done |
| Area         | `packages/plugin/src/config/retired-sources.ts`, `source-startupjobs`, `source-glassdoor`, `apps/mcp`, `tool_manifest.json`, README, docs |
| Last updated | 2026-12-09 |

Plan 12 Phase 4, decision W2 ([plan](../../../docs/plans/completed/2026-12-09-plan-12-after-0-11-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-09-plan-12-findings.md) §2); Q-167. Line references are **read** at `2a9290114`.

## 1. Problem

- StartupJobs logs two WARN lines on every search ("Primary API failed …, trying feed.json fallback", then "returned empty or invalid response") and returns an empty list with no diagnostic. The fan-out logs `empty` at debug, so since 0.11.0 those warns are its only trace (run 61: 10 of each in 10 searches, and no "unexpected format" line, so the feed request threw every time).
- Glassdoor warns `Glassdoor <detail>; not sending the search request` and returns `blocked` with the same detail, which the fan-out already logs at warn once an hour.

## 2. Evidence (plan 12 Phase 4 Step 1)

Live, 2026-12-09 UTC, one request at a time, User-Agent `EverJobs-research/1.0 (+https://github.com/jrmatherly/Trommel)`, from this workstation through its proxy:

| Time | Request | Answer |
| --- | --- | --- |
| 19:30:18 | `GET https://startup.jobs/robots.txt` | 200, 2,065 B. `User-agent: *` disallows only `*/apply$`, `/apply/*`, `/cdn-cgi/`, `/metrics/*`, `/reports/new`, the auth pages and template URLs, so both endpoints are allowed |
| 19:30:23 | `GET https://startup.jobs/api/jobs` (`Accept: application/json`) | 403, `server: cloudflare`, `cf-mitigated: challenge`, a "Just a moment..." page |
| 19:30:23 | `GET https://startup.jobs/feed.json` (`Accept: application/json`) | 403, the same challenge |

The plugin declares no `crawl` manifest, so production sends the honest User-Agent too (Spec 1690), and run 61's pattern (both endpoints failing on every search) fits the same challenge. Passing a Cloudflare challenge is out of the crawl policy.

## 3. Decisions

- **Retire, not fix.** Plan 12 W2 makes the fix conditional on the endpoints being usable: "If both endpoints are gone for good, the spec retires StartupJobs under Q-167 instead". Neither answers anything but a challenge within the crawl policy, which is Q-163's bar for Monster and CareerBuilder (a captcha wall for our User-Agent). StartupJobs joins `RETIREMENTS` as `{ question: 'Q-167', removeIn: '0.13.0' }`. Its service is marked `@deprecated` with that target. A board that comes back leaves the list (Q-163's resolution).
- It leaves the MCP source list (`apps/mcp/src/tools.ts`, `index.ts`, the generated ids), the README's sources table and `siteType` list, and joins the README's "Retired sources" section. `tool_manifest.json` does not name it.
- **Not done:** the plan's fix (both endpoints failing returns `classifyScrapeError(feedErr)`; an unreadable shape returns `fetch_error`). A retired plugin is not registered, so the code would never run before its deletion in 0.13.0.
- **Glassdoor:** both `not sending the search request` warns (`glassdoor.service.ts:81`, `:95`) move to debug. The `blocked` diagnostic and its detail are unchanged, and the fan-out's warn line for it stays.

### Contract

- A search naming `startupjobs` gets a `not_registered` row `retired (Q-167)`, counted as neither failed nor a problem. A category search no longer runs it: one fewer `perSource` row, and it was never in `problemSources`.
- Assay's sync: StartupJobs is `niche`, so its keyword runs stop listing it. Its stored rows go stale; Assay's D27 rule reads a source that is not listed as a warning (`not_listed`), not an alarm. A note to Assay.

## 4. Test plan

Shown failing at `2a9290114` first:
- `retired-sources.spec.ts`: `RETIREMENTS` is `{ startupjobs: { question: 'Q-167', removeIn: '0.13.0' } }`.
- `tools-list-sources.spec.ts`: the curated list drops to 143.
- Glassdoor: a homepage challenge reports `blocked` with its detail and logs no warn.

Then `test:scripts` (the MCP ids and the plugin rules), `test:core`, the startupjobs and glassdoor suites, the type check and `lint:docs`.

## 5. Records

`docs/questions.md` Q-167 resolved, `docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.12.0 (unreleased), the `RETIREMENTS` deviations row and a Glassdoor row, `docs/index.md`, `docs/log.md`, the note to Assay.
