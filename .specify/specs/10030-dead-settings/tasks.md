# Tasks: 10030 — `LOG_LEVEL` works; the five `DEFAULT_*` settings are removed

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10030 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1: The spec folder; every mention of the six settings found (spec §1); index and log rows; line references read at `70ee2556c`
- [ ] Task 2: Tests shown failing first: `resolveLogLevels` (unset, blank, each level, case, unknown); `assertEnv` refuses an unknown `LOG_LEVEL` and boots with a bad `DEFAULT_RESULTS_WANTED` or `DEFAULT_DISTANCE`; `configuration()` has no `defaults` or `logLevel`; `warnRemovedSettings` warns once per set variable without its value
- [ ] Task 3: Implement (`log-level-config.ts`, `main.ts`, `configuration.ts` with `readNumber`, `env-check.ts`); shipped files (`.env.example`, `docker-compose.yml`); docs (`README.md`, `docs/FAQ.md`, `docs/PERFORMANCE_TUNING.md`, `docs/UPGRADE_GUIDE.md` 0.9.0 and the 0.8.0 correction); records (audit rows, deviations row, `docs/log.md`); a local boot without a search; spec done
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`.
