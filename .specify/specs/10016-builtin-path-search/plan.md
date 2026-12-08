# Plan: 10016 — BuiltIn on robots-allowed path search pages

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10016 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase B of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order:

1. The spec (`docs(spec-10016): BuiltIn path search`).
2. The dated captures alone (`test(plugin/source-builtin): dated captures for Spec 10016`): the robots.txt, five trimmed job pages and Assay's 54 terms. Fixtures only, so every check stays green.
3. The tests with the code (`fix(plugin/source-builtin): parse today's cards from robots-allowed search pages`). The tests import `parseBuiltInCards`, `builtInSearchUrl` and the new constants, which do not exist before the code, so a commit of tests alone would fail the type check; they land with the code. The same commit adds the deviations row, removes `source-builtin` from `pacing` and `noServiceSpec` in `scripts/__tests__/fixtures/plugin-rules-baseline.json`, and sets this spec done.

Package touched: `@ever-jobs/source-builtin` (`builtin.service.ts`, `builtin.constants.ts`, `builtin.types.ts`, a new `__tests__/`). Shared helpers reused: `parseLocationList`, `getScrapeContext`, `classifyScrapeError`, `RobotsTxtCache` (tests).

## Risks

- Built In's terms of use forbid scrapers (F16). The owner accepted that (Q-155, D2).
- The card markup changes again. The tests pin today's captures; a markup change shows as cards with no title (skipped) or no fields, not as an error. The fixtures are dated so the next capture can be compared.
- A category in `BUILTIN_TERM_CATEGORIES` that is not measured may narrow a term too far. Only `data-analytics` and `sales` were measured; the rest follow Built In's own category names.
- Job ids change from a URL hash to `builtin-<n>`, so Assay sees every BuiltIn job as new once. Its old rows age out under D1a.
