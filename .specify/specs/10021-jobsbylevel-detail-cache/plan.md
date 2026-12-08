# Plan: 10021 — JobsByLevel: keep details a week and respect the daily limit

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10021 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase E of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order:

1. The spec (`docs(spec-10021): JobsByLevel keeps details a week and respects the daily limit`).
2. The captures alone (`test(plugin/source-jobsbylevel): dated captures for Spec 10021`): `jobsbylevel-get-job-not-found.2026-12-07.json`, the one live `get_job` answer, verbatim; `jobsbylevel-get-job-daily-limit.synthetic.json`, the refusal text from production's log in the same envelope (spec §2.1). Fixtures only, so every check stays green.
3. `feat(plugin/source-jobsbylevel): keep details a week and respect the daily limit`, with the new tests in `jobsbylevel.service.spec.ts` and `jobsbylevel.helpers.spec.ts`; `JOBSBYLEVEL_DETAIL_CACHE_TTL_MS` in `.env.example`; the deviations row; `API_CHANGELOG.md` and the `descriptionDepth` description give JobsByLevel's numbers, with Spec 10015's deviations row; spec done.

Plan 8's step "write the tests, run, expect FAIL" is run locally but not committed apart: the tests use constants and state functions that do not exist before their code, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green). The new service tests are run against the old service (with the new state functions stubbed in) to show they fail there, as Specs 10018 to 10020 did.

Packages touched: `@ever-jobs/source-jobsbylevel` (`jobsbylevel.constants.ts`, `jobsbylevel.state.ts`, `jobsbylevel.service.ts`, `jobsbylevel.helpers.ts`, `jobsbylevel.types.ts`); `@ever-jobs/models` (the `descriptionDepth` description only). Shared helpers reused: `getScrapeContext`, `isRefusalDiagnostics`, `refusalFromScrapeError`, `classifyScrapeError`, `looksLikeChallenge`, `extractEmails`, `markdownConverter`, `htmlToPlainText`.

## Risks

- The 7-day cache sends a description edited on the site in its old form until the entry expires or the process restarts: accepted (plan 8, Global constraints).
- The daily mark is matched on the server's text. If the operator rewords it, the plugin still stops at the refusal in each run (it is a rate-limit tool error, so §4.2 applies), and only the cross-run skip is lost: back to one refused call per run.
- A day's ~300 reads go to the first ~12 runs after 00:00 UTC; searches later in the day get only cached descriptions. That spends the cap on the earliest keywords' jobs, which is the same total as today, sooner.
- Phase E sends full text that a later scrape may replace with null (F18). Assay's guard is deployed (`v0.3.12`), and plan 8's Order still ships this with 0.7.0.
