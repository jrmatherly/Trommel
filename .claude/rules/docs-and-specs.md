---
paths:
  - "docs/**"
  - ".specify/**"
---

# Docs and specs

`npm run lint:docs` (`scripts/docs-lint.ts`) runs in CI. It checks links, index coverage, the log's order and uniqueness, spec headers and spec numbers. The other bullets are convention.

- Every file under `docs/` and `.specify/` is linked from `docs/index.md`. Add the row when you add a file.
- `docs/log.md` is append-only, newest entry at the top. Each `## <date>` header must be unique: a second entry on the same day needs `run N` or `Spec N` in its header, or goes under the existing header as a `###` section.
- A settled ambiguity goes in `docs/questions.md` with the options and the answer.
- Do not delete a doc. Move an outdated one to `docs/_archive/` (create it on first use).
- A spec lives in `.specify/specs/<NNN>-<slug>/` with `spec.md`, `plan.md` and `tasks.md`. `spec.md` and `plan.md` start with an H1 and a metadata table.
- `npm run spec:next` does not work in this clone yet. It reads the `origin` remote (or `SPEC_FORK_REPO`) and needs a row for this fork in `.specify/ranges.json`; the fork has neither (see `docs/upstream-review/deviations.md`). Writing a new spec here is blocked on that decision.
- A spec ported from upstream keeps upstream's number.
- Never port `docs/index.md`, `docs/log.md` or `docs/questions.md` hunks from an upstream commit. Write our own entry.
