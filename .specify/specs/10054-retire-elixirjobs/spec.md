# Spec 10054 — retire elixirjobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10054 |
| Status       | done |
| Area         | `packages/plugin/src/config/retired-sources.ts`, `source-elixirjobs`, `apps/mcp`, README, docs |
| Last updated | 2026-12-09 |

Plan 12 Phase G, decision R2 ([plan](../../../docs/plans/completed/2026-12-09-plan-12-after-0-11-0.md)); Q-168. Line references are **read** at `bc6dd15c0`.

## 1. Problem

elixirjobs' feed answered 5xx in production on 2026-12-08 and 2026-12-09 (log run 61), and 200 with 10 items in one check at 15:43 UTC 2026-12-09. Decision R2 waited for the 0.11.0 window: if it failed all day, retire it under Q-168 in 0.12.0. The 15:43 check (from this workstation, the research User-Agent) falls inside the window in which every production search got a 500, so the feed may still answer some networks or clients; production cannot use it either way. If it answers production again before 0.13.0, it leaves `RETIREMENTS` (Q-163's rule).

## 2. Evidence (home-cluster, read-only VictoriaLogs, 2026-12-09 20:35 to 20:50 UTC; log run 74)

| Window (UTC, 2026-12-09) | Release | Searches | `elixirjobs: fetch_error` | Answered (`ok` or `empty`) |
| --- | --- | --- | --- | --- |
| 02:50 to 16:20:22 | 0.11.0 | 54 | 54 | 0 |
| 16:20:22 to 20:31 | 0.11.1 | 17 | 17 | 0 |

Each failure is `Elixir Jobs scrape error: Request failed with status code 500` on `/rss`; its robots.txt answered 200 (03:00:01 and 16:30:01). 0.11.1 changed nothing in this plugin or the fan-out's logging. The fan-out logged it at ERROR once an hour (16 lines) and at debug in between.

## 3. Decisions

- **Retire.** It failed every search for 17.7 hours, which meets R2's rule. elixirjobs joins `RETIREMENTS` as `{ question: 'Q-168', removeIn: '0.13.0' }`; its service is marked `@deprecated` with that target. A board that answers again leaves the list (Q-163's resolution).
- It leaves the MCP source list (`apps/mcp/src/tools.ts`, `index.ts`, the generated ids), the README's sources table and `siteType` list, and joins the README's retired-sources paragraph. `tool_manifest.json` does not name it.

### Contract

- A search naming `elixirjobs` gets a `not_registered` row `retired (Q-168)`, counted as neither failed nor a problem. A category search no longer runs it: one fewer `perSource` row; it leaves `problemSources` and `sourcesFailed`, where its `fetch_error` row was on every search.
- Assay's sync: elixirjobs is `niche`, so its keyword runs stop listing it, and its stored rows go stale; Assay's D27 rule reads it as `not_listed` (a warning). A note to Assay with the 0.12.0 notes.
- The ERROR log loses its hourly `elixirjobs: fetch_error` line.

## 4. Test plan

Shown failing at `bc6dd15c0` first (2 failed):
- `retired-sources.spec.ts`: `RETIREMENTS` holds startupjobs (Q-167) and elixirjobs (Q-168), both `0.13.0`.
- `tools-list-sources.spec.ts`: the curated list drops to 142.

Then `test:scripts` (the MCP ids and the plugin rules), `test:core`, the elixirjobs suite, the type check and `lint:docs`.

## 5. Records

`docs/questions.md` Q-168 resolved, `docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.12.0 (unreleased), the `RETIREMENTS` deviations row, `docs/index.md`, `docs/log.md`, the note to Assay.
