# Plan: 10028 — Remove BuiltIn's and Dribbble's dead parsers

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10028 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 7 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10028): remove BuiltIn's and Dribbble's dead parsers`), with its `docs/index.md` row and `docs/log.md` entry.
2. `refactor(plugin): remove BuiltIn's and Dribbble's dead parsers`: the deletions of spec §2 and the Dribbble `__NEXT_DATA__` test; the records (deviations rows 82 and 85, Specs 10016 and 10017 amended, plan 9 Phase 7, `docs/index.md` plan row); spec done.

A deletion phase: no failing-first test. The two plugins' suites run before and after, with counts.

Packages touched: `@ever-jobs/source-builtin`, `@ever-jobs/source-dribbble`.

## Risks

- **Dribbble on a page with `__NEXT_DATA__`:** it would now be read from its cards, without a description. No live page has served it since Spec 10017 measured it; the dated fixture has none.
- **A caller of `BuiltInService.extractFromNextData` or `processJob` outside the repository:** they were public statics of an exported class. Nothing in the repository calls them, and the package is not published.
