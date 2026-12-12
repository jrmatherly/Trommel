---
paths:
  - "docs/**"
  - ".specify/**"
---

# Docs and specs

`npm run lint:docs` (`scripts/docs-lint.ts`) runs in CI. It checks links, index coverage, the log's order and uniqueness, spec headers, spec numbers, `/Users/<name>/` paths in any doc, an unticked task in one of this fork's specs (10000 to 19999) whose status is done, and an unticked step in a plan under `docs/plans/completed/` (the four 2026-12-03 plans are a fixed baseline), and a table row whose cell count differs from its header (write a `|` in text, code spans included, as `\|`; eleven upstream specs are a fixed baseline). The other bullets are convention.

- Every file under `docs/` and `.specify/` is linked from `docs/index.md`. Add the row when you add a file.
- `docs/log.md` is append-only, newest entry at the top. Each `## <date>` header must be unique: a second entry on the same day needs `run N` or `Spec N` in its header, or goes under the existing header as a `###` section.
- The commit that finishes a task ticks its box in the spec's `tasks.md` and in the plan, and adds its `docs/log.md` entry. Do not leave ticks for a close-out commit.
- When every task of a plan under `docs/plans/` is done, `git mv` the plan to `docs/plans/completed/`, set the spec's status to done, and repoint every link to the old path (`docs/index.md`, `docs/plans/completed/2026-12-03-audit-findings.md`, the spec folder, `docs/upstream-review/deviations.md`). `npm run lint:docs` finds a link you missed.
- A settled ambiguity goes in `docs/questions.md` with the options and the answer.
- Do not delete a doc. Move an outdated one to `docs/_archive/` (create it on first use).
- A spec lives in `.specify/specs/<NNN>-<slug>/` with `spec.md`, `plan.md` and `tasks.md`. `spec.md` and `plan.md` start with an H1 and a metadata table.
- This fork's spec numbers are 10000 to 19999 (`.specify/ranges.json`, row `jrmatherly`). `npm run --silent spec:next` prints the next one. It finds the row by matching the `origin` remote (`jrmatherly/Trommel`) against the row's `repo`.
- A spec ported from upstream keeps upstream's number.
- Never port `docs/index.md`, `docs/log.md` or `docs/questions.md` hunks from an upstream commit. Write our own entry.
