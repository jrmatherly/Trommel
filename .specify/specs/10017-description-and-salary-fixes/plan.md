# Plan: 10017 — Himalayas pay periods, jobstreet descriptions, Dribbble cards

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10017 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase F of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order:

1. The spec (`docs(spec-10017): Himalayas pay periods, jobstreet descriptions, Dribbble cards`).
2. The dated captures alone, one commit per plugin (`test(plugin/source-<id>): dated captures for Spec 10017`): Himalayas' robots.txt and one API page trimmed to 4 jobs; jobstreet's challenge page; Dribbble's robots.txt, its job list trimmed to the 40 cards and one job page trimmed to its JSON-LD and description. Fixtures only, so every check stays green.
3. `fix(plugin/source-himalayas): pay period from salaryPeriod`, with `himalayas.service.spec.ts`.
4. `fix(plugin/source-jobstreet): full description over the teaser`, with `jobstreet.service.spec.ts`.
5. `fix(plugin/source-dribbble): parse today's cards and keep the whole description`, with `dribbble.service.spec.ts`; the three deviations rows; spec done.

Each plugin's tests land in its code commit. A commit of tests alone would pass the type check (they use only fields that exist), but its jest run would fail, and AGENTS.md §8 wants each commit green; so they are folded into the code commits. Each code commit removes its id from `noServiceSpec` in `scripts/__tests__/fixtures/plugin-rules-baseline.json`, since its new spec asserts on `diagnostics`.

Packages touched: `@ever-jobs/source-himalayas` (`himalayas.service.ts`, `himalayas.types.ts`, `himalayas.constants.ts`), `@ever-jobs/source-jobstreet` (`jobstreet.service.ts`, `jobstreet.constants.ts`), `@ever-jobs/source-dribbble` (`dribbble.service.ts`). Shared helpers reused: `getCompensationInterval`, `parseLocationList`, `classifyScrapeError`, `RobotsTxtCache` (tests).

## Risks

- jobstreet answers a Cloudflare challenge to every request seen (spec §3.2), so its change is untested against a live response; the flag stays `false` until a capture shows the description is the page's full text.
- Dribbble's ids change from a URL hash to `dribbble-<n>`. The old parser found no card on today's page (spec §3.3), so no recent row in Assay carries a hash id (inferred).
- Dribbble jobs now reach Assay with no description until a job-page spec lands (spec §5).
