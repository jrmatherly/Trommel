# Plan: 10062 — Remove nx, ESLint and `@types/uuid`; keep the Prisma CLI out of the API image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10062 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 16 P2 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md)). One commit on `develop` (the tooling test covers both halves, so two commits would leave the first red).

Packages touched: the root `package.json` and lockfile, both Dockerfiles, and docs. No source code under `apps/` or `packages/` changes.

Risk: medium. The lockfile changes reach every plugin suite, which runs in CI. The prune is checked on the built image.
