# Spec 10055 — retire larajobs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10055 |
| Status       | done |
| Area         | `packages/plugin/src/config/retired-sources.ts`, `source-larajobs`, `apps/mcp`, README, docs |
| Last updated | 2026-12-09 |

Plan 12 Phase G, a finding of E1 (log run 74); Q-169. Line references are **read** at `ab7ad9e6e`.

## 1. Problem

larajobs reads `https://larajobs.com/feed` (`larajobs.constants.ts:1`). In production that feed answered 404 on all 71 searches from 02:50 to 20:31 UTC 2026-12-09 (home-cluster, log run 74). Axios reports a 404 as `ERR_BAD_REQUEST`, which classifies as `bad_input`, so every search carried a `larajobs: bad_input` row and an ERROR line an hour, though the caller sent nothing wrong.

## 2. Evidence (live, 2026-12-09 UTC, on the owner's yes; User-Agent `EverJobs-research/1.0 (+https://github.com/jrmatherly/Trommel)`, one request at a time)

| Time | Request | Answer |
| --- | --- | --- |
| 20:36:01 | `GET https://larajobs.com/robots.txt` | 200, 131 B. Disallows only `/?`, `/*-jobs?`, `/*-jobs/*?`, `/index.php`; `/feed` is allowed |
| 20:36:08 | `GET https://larajobs.com/feed` | 404, the site's own HTML page (10,052 B), `cf-cache-status: DYNAMIC`, no challenge |
| 20:36:15 | `GET https://larajobs.com/` | 200, 414,879 B of listings, no RSS or Atom `<link>` and no feed link |
| 20:47:53 | `GET https://larajobs.com/developers` | 200. "LaraJobs for developers · API 1.0" |

The developers page offers one programmatic access: an MCP server at `https://larajobs.com/mcp`, behind OAuth with a LaraJobs account, for "read-only, personal, non-commercial use … No alerts for others, resale, redistribution, standalone feeds or database reconstruction". It returns no full descriptions and allows 30 tool calls an hour per account.

## 3. Decisions

- **Retire.** The feed is gone, not moved. The replacement's terms exclude Trommel's use: Trommel serves Assay, which other people use, so its results are redistributed, and a server-held OAuth token is not one person's own client. Reading the homepage's HTML instead would be the "database reconstruction" the same terms forbid. larajobs joins `RETIREMENTS` as `{ question: 'Q-169', removeIn: '0.13.0' }`; its service is marked `@deprecated`.
- It leaves the MCP source list (`apps/mcp/src/tools.ts`, `index.ts`, the generated ids), the README's sources table and `siteType` list, and joins the README's retired-sources paragraph. `tool_manifest.json` does not name it.
- **Not changed:** a 404 reads as `bad_input` on purpose (`classifyScrapeError`, `packages/models/src/dtos/scrape-diagnostics.dto.ts:314-320`, whose comment names a dead board as the likeliest 404), and since Spec 10044 `bad_input` logs at error unless it is a caller's input, so a dead feed still reaches the operator.

### Contract

- A search naming `larajobs` gets a `not_registered` row `retired (Q-169)`, counted as neither failed nor a problem. A category search no longer runs it: one fewer `perSource` row; it leaves `problemSources` and `sourcesFailed`, where its `bad_input` row was on every search.
- Assay's sync: larajobs is `niche`, so its keyword runs stop listing it and its stored rows go stale; Assay's D27 rule reads it as `not_listed` (a warning). A note to Assay with the 0.12.0 notes.

## 4. Test plan

Shown failing at `ab7ad9e6e` first (2 failed):
- `retired-sources.spec.ts`: `RETIREMENTS` holds startupjobs (Q-167), elixirjobs (Q-168) and larajobs (Q-169), all `0.13.0`.
- `tools-list-sources.spec.ts`: the curated list drops to 141.

Then `test:scripts`, `test:core`, the type check and `lint:docs`. larajobs has only a live e2e suite, which CI skips.

## 5. Records

`docs/questions.md` Q-169, `docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.12.0 (unreleased), the `RETIREMENTS` deviations row, `docs/index.md`, `docs/log.md`, plan 12, the note to Assay.
