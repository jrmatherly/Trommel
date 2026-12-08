# Plan: 10018 — Dice: work mode, job type and full descriptions from the job page

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10018 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase A of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order:

1. The spec (`docs(spec-10018): Dice detail descriptions`).
2. The dated captures alone (`test(plugin/source-dice): dated captures for Spec 10018`): robots.txt as served; the search API page without `fields=` trimmed to 3 jobs and with `fields=` trimmed to 6 (one per work-mode list seen, the three captured detail pages among them); three job pages trimmed to their title and JSON-LD; and `challenge.synthetic.html`. Fixtures only, so every check stays green.
3. `fix(plugin/source-dice): map work mode and job type from the search API`, with `dice.mapping.spec.ts`; `source-dice` leaves `pacing`.
4. `feat(plugin/source-dice): full descriptions from the job page, capped and cached`, with `dice.detail.spec.ts` and the budget tests in `dice.service.spec.ts`; `DICE_MAX_DETAIL_FETCHES` in `.env.example`; the deviations row; `API_CHANGELOG.md` and the `descriptionDepth` description name Dice; spec done.

Plan 8's steps "write the test, run, expect FAIL" are run locally but not committed apart: the tests import `mapDiceSearchJob`, `parseDiceDetail` and the new constants, which do not exist before their code, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green). They are folded into their code commits.

Packages touched: `@ever-jobs/source-dice` (`dice.service.ts`, `dice.constants.ts`, `dice.types.ts`, new `dice.detail.ts`); `@ever-jobs/models` (the `descriptionDepth` description only). Shared helpers reused: `BoundedTtlCache`, `parseJobPostingLd`, `markdownConverter`, `htmlToPlainText`, `extractSalary`, `parseLocationList`, `getScrapeContext`, `classifyScrapeError`, `getJobTypesFromString`, `RobotsTxtCache` (tests).

## Risks

- Phase A sends a full text that a later scrape may replace with the summary (F18). It must not reach a deployed Trommel before Assay's guard (plan 8, Order); 0.7.0 is the gate.
- The detail page is a Next.js page, not an API. The JSON-LD block is the stable part; a page without it parses to `null`, reported as `blocked`, and the job keeps its summary.
- Up to 2,400 extra requests a day to `www.dice.com` (spec §4.4), paced one a second.
- The HTML fallbacks request robots-refused URLs for a keyword (spec §3.5); unchanged here.
