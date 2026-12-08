# Tasks: 10026 — Remove `EVER_JOBS_EMPTY_SEARCH=allow`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10026 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 5, Step 1): The spec folder; every reader of `search.emptySelection` found; index and log rows; line references read at `1955c8ca6`
- [ ] Task 2 (Step 2): Tests shown failing first: `allow` stops the boot naming its removal; `refuse` and unset boot; `configuration()` has no `search.emptySelection`; a configuration that still says `allow` changes nothing in `assertSelectsSources`; the two service harnesses name their sources; the B5 cases still give 400
- [ ] Task 3 (Step 3): Implement (`env-check.ts`, `configuration.ts`, `jobs.service.ts`, the `jobs.controller.ts` comment); records (`API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, `.env.example`, deviations row 79, Spec 10014 §3, Q-154, `AGENTS.md` §7, `CLAUDE.md`, plan 9 Phase 5); spec done
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`.
