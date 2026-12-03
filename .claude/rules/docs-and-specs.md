---
paths:
  - "docs/**"
  - ".specify/**"
---

# Docs and specs

`npm run lint:docs` (`scripts/docs-lint.ts`) runs in CI and checks these.

- Every file under `docs/` and `.specify/` is linked from `docs/index.md`. Add the row when you add a file.
- `docs/log.md` is append-only, newest entry at the top, one entry per change.
- An ambiguity goes in `docs/questions.md` with options and the default taken.
- Do not delete a doc. Move an outdated one to `docs/_archive/`.
- A spec lives in `.specify/specs/<NNN>-<slug>/` with `spec.md`, `plan.md` and `tasks.md`. Each starts with an H1 and a metadata table.
- Get a spec number from `npm run spec:next`. Numbers come from the bands in `.specify/ranges.json`; this fork has no band yet (see `docs/upstream-review/deviations.md`), so reserve one before writing the first spec here.
- A spec ported from upstream keeps upstream's number.
- Never port `docs/index.md`, `docs/log.md` or `docs/questions.md` hunks from an upstream commit. Write our own entry.
