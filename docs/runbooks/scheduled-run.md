# Scheduled unattended run

Upstream drives this repository with an hourly scheduled task named `ever-jobs`. Each run is an autonomous, non-interactive session. This page holds that procedure. It was moved out of `CLAUDE.md`, where it told every session, interactive ones included, that no user was present.

It applies only to a session started for that run.

## Operating mode

- The user is not present. Do not ask clarifying questions.
- Record an ambiguity in `docs/questions.md` and continue with a defensible default.
- Inspect previous progress in `docs/log.md` before starting new work.
- Commit and push at the end of a run when tests are green.

## Per-run checklist

1. Read the top entries of `docs/log.md` to see what the last run did.
2. Health-check the docs (`docs/index.md`, `docs/log.md`, `docs/questions.md`).
3. Pick the next pending task from `.specify/specs/*/tasks.md` (lowest unchecked).
4. If a task is too large, decompose it before starting.
5. Implement, write or extend tests, run the relevant suite.
6. Update `docs/log.md` with what was done, then commit and push.
