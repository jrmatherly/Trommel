# Tasks: 10062 — Remove nx, ESLint and `@types/uuid`; keep the Prisma CLI out of the API image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10062 |
| Status       | done |
| Last updated | 2026-12-11 |

- [x] T1 — Red: the four `build-tooling.spec.ts` cases fail at `d0dfae454`. Accept: output in `notes.md`.
- [x] T2 — Remove nx, its three files, its overrides, ESLint and `@types/uuid`; regenerate the lockfile. Accept: `npm run build` writes both entry files; `prisma-versions.spec.ts` passes; the moved versions are listed in the log.
- [x] T3 — Docs and the deviations row; the log records both advisories as accepted (O1). Accept: `npm run lint:docs`.
- [x] T4 — `Dockerfile` prunes `--omit=optional`; image checks before and after. Accept: the checks in spec §5, recorded in `notes.md`.
- [x] T5 — Type check, `test:core`, `test:scripts`. Accept: all green; the plugin suites are left to CI.
