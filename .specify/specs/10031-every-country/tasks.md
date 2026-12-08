# Tasks: 10031 — keep every country a job is open to

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10031 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1: The spec folder; index and log rows; line references read at `3b38bfdb9`
- [ ] Task 2: Tests shown failing first: the parser cases (spec §6), the canonical key, `toLocationObject`'s text fallback, Himalayas
- [ ] Task 3: Implement (`location-parser.ts`, `himalayas.service.ts`); every plugin calling `parseLocationList` in slices; records (API changelog, upgrade guide, deviations rows, log); spec done
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`.
