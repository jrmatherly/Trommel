# Plan: 10015 — Say whether a description is the posting's full text

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10015 |
| Status       | done |
| Last updated | 2026-12-07 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 0 of [plan 8](../../../docs/plans/completed/2026-12-07-plan-8-descriptions-and-skills.md). Commits in this order: the spec (Step 1), then the tests with the field, the `descriptionDepth` description, the `docs/API_CHANGELOG.md` entry and the deviations row (Steps 2 and 3). The tests fail the type check until the field exists, so they land in the same commit as the field to keep every commit green.

Packages touched: `@ever-jobs/models` (`job-post.dto.ts`, `scraper-input.dto.ts`, a new test), `@ever-jobs/common` (a test only).

## Risks

- A consumer that rejects unknown keys would fail on the new key. Assay's client passes the job object through (`parseJobPost`), and the field is absent unless a plugin sets it, which no plugin does in this spec.
- A plugin that later sets `true` on a snippet makes Assay keep a snippet over a later full text. Each board's spec owns the meaning of its value and tests it.
