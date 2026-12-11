# Tasks: 10061 — CI: block on the plugin unit suites and build the MCP image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10061 |
| Status       | done |
| Last updated | 2026-12-11 |

- [x] T1 — Check: the three unit shards were `success` on the newest `develop` run. Accept: run id and conclusions in the log entry.
- [x] T2 — Red: the two new `ci-workflow.spec.ts` cases fail at `2bccb632b`. Accept: output in `notes.md`.
- [x] T3 — Green: `continue-on-error` off `test-sources`; `Build the MCP image` in `docker`; ARC, `ci-builds` and `act` comments rewritten. Accept: `npx jest scripts/__tests__/ci-workflow.spec.ts` passes.
- [x] T4 — `plugin-registration.spec.ts` reads `src/` (and `__tests__/` for the service-spec rule) recursively. Accept: `npm run test:scripts` goes from 500 to 502, the two new `ci-workflow.spec.ts` cases and nothing else.
- [x] T5 — `docs/CI.md` and the Q-160 **Done** line. Accept: `npm run lint:docs`.
