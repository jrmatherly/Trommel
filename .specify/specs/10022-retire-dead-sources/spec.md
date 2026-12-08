# Spec 10022 — Retire naukri, joinrise and echojobs, and report a named source that is not registered

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10022 |
| Status       | done |
| Area         | `@ever-jobs/plugin` (discovery), `apps/api` (search fan-out), `apps/mcp`, `apps/cli`, docs |
| Last updated | 2026-12-08 |

Plan 9 Phase 1 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)), decisions E1 and E2; the owner's decision on [Q-159](../../../docs/questions.md). The `not_registered` reason comes from Spec 1680 (a delegating plugin whose backend is missing); the disabled-sources variable from Spec 001 §FR-6. Figures are labelled **read** (from code, with the place, at `c800d33d0`) or **measured**.

## 1. Problem

1. **Three sources never return a job.** naukri, joinrise and echojobs have returned nothing since Trommel's first production log (2026-12-05, measured); Assay holds no row from them (measured). naukri's Akamai filter drops the honest User-Agent, and every keyword run waits 60 s for its robots.txt; joinrise's origin answers Cloudflare 504 and its apex has no address; echojobs answers Vercel's bot challenge on every path (home-cluster triage, 2026-12-08, Q-159). They cost each search time and a failed row, and the MCP server, the CLI, the README and `tool_manifest.json` still offer them.
2. **A named source that is not registered vanishes.** A request whose `siteType` names a site with no registered scraper (disabled by `EVER_JOBS_DISABLED_SOURCES`, or a `companyUrl` on a board whose plugin is disabled) gets a 200 with nothing for that site and no `perSource` row: the fan-out logs `Unknown site` and skips it (`apps/api/src/jobs/jobs.service.ts:812-816`, read). A caller cannot tell "the board is empty" from "this server does not run that source". Retiring three sources by unregistering them would make this the answer for every caller that still names them.

## 2. Scope

### 2.1 Retired sources (E1)

- `packages/plugin/src/config/retired-sources.ts` exports `RETIRED_SOURCES: readonly Site[]` = `[Site.NAUKRI, Site.JOINRISE, Site.ECHOJOBS]`, `isRetiredSource(site)` and `notRegisteredDetail(site, env?)` (§2.2), all exported from `@ever-jobs/plugin`.
- `PluginDiscoveryService` skips a retired site at registration, before the env check, and logs `Skipping retired plugin: <name> (<site>) — retired (Q-159), removal target 0.9.0`. The summary line counts them apart: `(<n> disabled via env, <m> retired)`. A retired site listed in `EVER_JOBS_DISABLED_SOURCES` is not reported as a typo. Nothing re-enables a retired source; an operator who needs one runs an older release.
- The three packages stay in the four registration places (enum, plugin index, tsconfig paths, jest mapper) and in `apps/api`'s and `apps/cli`'s module lists, so `scripts/__tests__/plugin-registration.spec.ts` is unaffected; their `Site` values stay, so a request naming one still passes validation and gets the row of §2.2. Each service class is marked `@deprecated` with removal target 0.9.0 and Q-159 as the reason.
- They are no longer offered: the MCP curated list (`apps/mcp/src/tools.ts`) and guide (`apps/mcp/src/index.ts`); the generated MCP id list (`scripts/generate-mcp-source-ids.ts` leaves retired ids out, and `scripts/__tests__/mcp-sources.spec.ts` compares against the Site values that are not retired); the default `DEFAULT_SITE_NAMES` (`apps/api/src/config/configuration.ts:96`); the CLI's `--site` help (`apps/cli/src/commands/search.command.ts:435`) and `docs/CLI.md:263`; `tool_manifest.json:15`; the README (source tables, the `siteType` list, the list-mode example, the Naukri section); `docs/PERFORMANCE_TUNING.md:50`.

Categories need no change: `DEFAULT_SEARCH_CATEGORIES` lists categories, not sites (`packages/models/src/enums/site-category.enum.ts:29`, read), and a category search selects from the registry, which no longer holds the three.

### 2.2 A named source that is not registered (E2)

When the selection names a site the registry has no scraper for, the search adds one `perSource` row for it:

| Field | Value |
| --- | --- |
| `site` | the site |
| `count` | 0 |
| `reason` | `not_registered` (existing reason) |
| `detail` | `retired (Q-159)` for a retired site; else `disabled by EVER_JOBS_DISABLED_SOURCES` when the variable lists it; else `not registered` |

- The row is added on both returns of `JobsService.searchJobsWithDiagnostics`: the early return when no scraper was selected (`jobs.service.ts:853-860`) and the end of the fan-out, after the list-mode rows (`:1376`).
- It is not a source that ran: it joins neither `ranRows` (so not `sourcesFailed`) nor `problemSources` / `problemSourcesTotal`, and `complete` and `stopReason` are unchanged. A client that decides expiry per source (Spec 1721 FR-20) may therefore expire a retired source's postings, which is the intent.
- The response stays a 200. The warning `Unknown site: <site>` becomes `<site> not registered: <detail>`.
- Only an explicit selection can name an unregistered site: the default and `companySlug`-only selections come from the registry (`jobs.service.ts:779-787`, read).
- A request that names only an unregistered site still selects no scraper, so `include_raw` and `deadline_ms` keep their 400 ("requires exactly one source; got 0"), as today.
- The `not_registered` JSDoc in `packages/models/src/dtos/scrape-diagnostics.dto.ts` names both meanings.

Assay sends no `siteType` in either sync (plan 9 E2), so it sees no new row; it already alarms on a listed `not_registered` (`assay/packages/triggers/src/ingest/run-sync.ts:529`).

## 3. Non-goals

- Deleting the three packages, their `Site` values or their registrations: 0.9.0.
- A setting to re-enable a retired source.
- Rows for sources a category or default selection did not pick.
- The robots.txt fetch cap (plan 9 Phase 2, Spec 10023).

## 4. Contracts

- `@ever-jobs/plugin`: `RETIRED_SOURCES`, `RETIRED_SOURCE_DETAIL` (`'retired (Q-159)'`), `isRetiredSource(site: string): boolean`, `notRegisteredDetail(site: string, env?: NodeJS.ProcessEnv): string`.
- REST JSON `per_source` (and `per_source_summary`) and GraphQL `perSource`: the new row as §2.2. NDJSON carries no per-source lines; its `end` line's completeness fields are unchanged by the row.
- MCP `list_sources` no longer lists the three.

## 5. Test plan

- `packages/plugin/__tests__/retired-sources.spec.ts`: the list holds exactly the three; `notRegisteredDetail` gives each of the three details, retired winning over env.
- `packages/plugin/__tests__/plugin-discovery-disabled.spec.ts`: discovery skips a retired plugin, logs why, and a retired id in the env var is not called a typo.
- `apps/api/src/jobs/__tests__/jobs.service.not-registered.spec.ts`: a request naming only `naukri` returns no jobs and one `not_registered` row with detail `retired (Q-159)`; naming `naukri` and a live source returns the live source's jobs plus the row; a site disabled by env gets the same row with its own detail; a site neither retired nor disabled gets `not registered`; in each, `completeness.problemSources` has no entry for it, `sourcesFailed` is 0 and `complete` is true (the NDJSON `end` line is this record, written by the controller).
- `scripts/__tests__/mcp-sources.spec.ts`: the generated list holds the Site values that are not retired, and the curated list names no retired id.
- The new tests fail on `c800d33d0` (shown in the implementation's report).
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`.
