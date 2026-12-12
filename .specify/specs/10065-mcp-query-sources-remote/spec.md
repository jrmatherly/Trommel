# Spec 10065 — MCP search tools: a required query, per-source reasons, `isRemote`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10065 |
| Status       | done |
| Area         | `apps/mcp/src/tools.ts`; `apps/mcp/__tests__/`; docs |
| Last updated | 2026-12-11 |

Plan 16 P5 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), findings F14 to F16). Every claim below was read at `1ceb98cea` on 2026-12-11.

## 1. Problem

1. **F14: a blank query crawls the default sources.** `search_jobs`, `search_remote_jobs` and `get_salary_insights` default a missing `query` to `''` (`apps/mcp/src/index.ts`), and `buildSearchRequestBody` sends `searchTerm: ''` with the default categories: a list-mode crawl of every default source. The SDK does not validate a tool's `inputSchema`.
2. **F15: a board that never ran reads as "0 jobs".** The API returns `per_source` rows only with `?diagnostics` (`jobs.controller.ts` reads the mode; with none the rows are `[]`). The MCP posts with no query parameter and reads only `jobs` and `exclusion_metrics`, so an out-of-market, blocked or broken board has no reason in the tool's answer.
3. **F16: `remote_only` is a client filter only.** The body carries no `isRemote`, so the API returns on-site jobs that the MCP then drops before cutting to `limit`.

## 2. Scope

1. `export function requireQuery(args: unknown): string` in `tools.ts` returns the trimmed `query`, or throws `Error('query is required: give a job title or keyword')` when `args` is not an object or `query` is missing, not a string, or blank. `runJobSearch`, which all three search tools go through, calls it before any request when the search names no `source` and no `company` (the default-category crawl of F14), and searches for the trimmed value. A search that names one board or company with a blank query lists that board's jobs, as before. `searchRemoteJobs` calls it too, since it names every remote board itself. The handler's `catch` in `index.ts` turns the error into a tool error.
2. The search posts to `/api/jobs/search?diagnostics=true` (actionable rows only, the API's default cap).
3. `SearchResponse.sources?: { by_reason: Record<string, number>; problems: Array<{ source: string; reason: string; detail?: string }> }`. `by_reason` is `per_source_summary.by_reason` as sent (complete in every mode). `problems` maps each `per_source` row `{ site, reason, detail }` to `{ source, reason, detail }`, at most 20 rows, `detail` cut to 200 characters and left out when absent. `sources` is left out when the API sent no `per_source_summary`, or one whose `total` is 0 (a cache hit, which carries no per-source rows).
4. `buildSearchRequestBody` adds `isRemote: true` (`is_remote: true` in the snake style, both in `both`) when `remoteOnly` is set, and nothing otherwise. The client filter stays, since a source may ignore the flag.

## 3. Non-goals

- Validating every tool argument against its `inputSchema`.
- `?diagnostics=all` or a configurable cap.
- Changing the API.

## 4. Contracts

- `search_jobs` with no usable query and no `source` or `company`, `search_remote_jobs` and `get_salary_insights` with no usable query return a tool error and send no request (was: a crawl of the default sources, or of every remote board). `search_jobs` naming a `source` or `company` with a blank query is unchanged.
- The search response gains `sources` (additive).
- The request body gains `isRemote` for `remote_only` and `search_remote_jobs` (the API's `JobSearchDto` already accepts it).

## 5. Test plan

Red first (notes): `requireQuery` on `undefined`, `{}`, a blank and a numeric query throws, and trims a valid one; a blank query with a `company` or a `source` still posts, with `searchTerm: ''`; `searchJobs`, `searchRemoteJobs` and `getSalaryInsights` with a blank query reject and post nothing; the remote key in each style and its absence; the posted URL ends with `?diagnostics=true`; `sources` built from a summary and one `not_registered` row (actionable per `ACTIONABLE_SCRAPE_REASONS`), the 20-row and 200-character caps, and no `sources` without a summary. Type check, `test:core`, `test:scripts`, `lint:docs`.
