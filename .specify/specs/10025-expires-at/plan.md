# Plan: 10025 — Expiry dates from Himalayas and bdjobs, and closing dates out of `datePosted`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10025 |
| Status       | done |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase 4 of [plan 9](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md). Commits in this order:

1. The spec (`docs(spec-10025): expiry dates from Himalayas and bdjobs, and closing dates out of datePosted`), with its `docs/index.md` row and `docs/log.md` entry.
2. `feat: expiry dates from Himalayas and bdjobs, and closing dates out of datePosted`: `JobPostDto.expiresAt`; `toExpiresAt` in `@ever-jobs/common`; the six plugins; the MCP, CSV and manifest parity for `expiresAt` and `descriptionComplete`; tests; the records (`API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, a deviations row, Q-160, plan 9 Phase 4 and Phase R's note); spec done.

The tests are written first and run on `88f832911` plus the spec commit, and shown failing, then committed with the code in one commit: the converter's tests import an export that does not exist before it, so a tests-only commit would fail the type check (AGENTS.md §8 wants each commit green).

Packages touched: `@ever-jobs/models`, `@ever-jobs/common`, `source-himalayas`, `source-bdjobs`, `source-ats-varbi`, `source-ats-tribepad`, `source-ats-hireserve`, `source-ats-applied`, `apps/mcp`, `apps/cli`; `tool_manifest.json`.

## Risks

- Within each of the four ATS sites the jobs no longer follow their closing date, and a dedup cluster of two jobs from the same one of those sites keeps the one listed first (spec §2.5; across sources the site name decides, unchanged). Accepted: a future posting date was wrong.
- Review M1, M2: the four plugins' date parsing is replaced by `parseCalendarDay` in `@ever-jobs/common`, so a free-text date no longer depends on the host's time zone and a slash date is day first. A format it does not read (a localised month, `MM/DD/YYYY`) now gives no `expiresAt` where `new Date` may have guessed one.
- Assay's `expires_at` is overwritten by every run; a source that sends `expiresAt` on some runs and not others makes it flip. Himalayas and bdjobs send it on every row; Dice is held back for this reason (Q-160).
- Assay's cleanup in `delete` mode would remove rows past their expiry. Its default is `dry-run`; Best-for-me's "not expired" filter already shipped in Assay `v0.3.14` (release review, 2026-12-08), so the mode is Assay's call.
- Two CSV columns appended: a reader that indexes columns by position keeps every earlier position; a reader that checks the column count sees two more.
