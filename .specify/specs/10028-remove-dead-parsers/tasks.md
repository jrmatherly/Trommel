# Tasks: 10028 — Remove BuiltIn's and Dribbble's dead parsers

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10028 |
| Status       | in progress |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 7, Step 1): The spec folder; every reader of each removed symbol found, and every other `@deprecated` naming 0.8.0 checked; index and log rows; line references read at `1e1e72329`
- [ ] Task 2 (Step 2): Delete the code of spec §2 and the Dribbble `__NEXT_DATA__` test; the two suites before (2 suites, 29 tests) and after (2 suites, 28 tests); records (deviations rows 82 and 85, Specs 10016 §4.6 and 10017 §4.3, plan 9 Phase 7 and status line, `docs/index.md` plan row); spec done
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, the BuiltIn and Dribbble suites.
