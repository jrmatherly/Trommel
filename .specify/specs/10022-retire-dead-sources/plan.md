# Plan: 10022 — Retire naukri, joinrise and echojobs, and report a named source that is not registered

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10022 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 1 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10022): retire naukri, joinrise and echojobs, and report a named source that is not registered`), with its `docs/index.md` row and `docs/log.md` entry.
2. `feat: retire naukri, joinrise and echojobs, and report a named source that is not registered`: `retired-sources.ts` and its exports; discovery skips the three; the fan-out's `not_registered` rows; the `@deprecated` tags; the MCP, CLI, config, manifest and README lists; the generator and its drift test; tests; `API_CHANGELOG.md`, `UPGRADE_GUIDE.md` (0.8.0), `docs/CRAWL_POLICY.md`, Q-159, the deviations row; spec done.

The tests are run against `c800d33d0` before the code is written, to show they fail there, and committed with the code: they import `@ever-jobs/plugin` exports that do not exist before it, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green).

Packages touched: `@ever-jobs/plugin` (`config/retired-sources.ts`, `discovery/plugin-discovery.service.ts`, `index.ts`); `@ever-jobs/models` (the `not_registered` JSDoc); `apps/api` (`jobs.service.ts`, `config/configuration.ts`); `apps/mcp` (`tools.ts`, `index.ts`, `source-ids.generated.ts`); `apps/cli` (`search.command.ts`); `@ever-jobs/source-naukri`, `source-joinrise`, `source-echojobs` (the `@deprecated` tag only); `scripts/generate-mcp-source-ids.ts`.

## Risks

- A client that named one of the three now gets a `not_registered` row where it got a failed row; it may expire their postings (spec §2.2). Assay names none.
- `notRegisteredDetail` reads `EVER_JOBS_DISABLED_SOURCES` at request time, while discovery read it at boot. The variable does not change in a running process, so both agree; it is read only when a named site is unregistered, so the default path pays nothing.
- The `DEFAULT_SITE_NAMES` default loses `naukri`; an operator who set the variable keeps their own value, and a retired id in it is reported as `not_registered`.
