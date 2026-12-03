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
- This fork's spec numbers are 10000 to 19999 (`.specify/ranges.json`, row `jrmatherly`). `npm run spec:next` prints the next one. It finds the row from the `origin` remote, and there is none yet, so run it as `SPEC_FORK_REPO=jrmatherly/ever-jobs npm run --silent spec:next`. Without the variable it exits 1 with "Could not determine the origin repo".
- A spec ported from upstream keeps upstream's number.
- Never port `docs/index.md`, `docs/log.md` or `docs/questions.md` hunks from an upstream commit. Write our own entry.
