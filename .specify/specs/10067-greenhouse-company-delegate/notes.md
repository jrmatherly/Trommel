# Notes: 10067 — Greenhouse company plugins delegate to the shared plugin

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10067 |
| Last updated | 2026-12-11 |

## Counts (Step 1), at `421500861`

`rg -l "api\.greenhouse\.io" packages/plugins/source-company-*/src/*.service.ts`: 807. None of them matches `getScraper\(` (`rg --files-without-match`: 807), so 806 to rewrite plus stratolaunch. `rg -l 'Site\.GREENHOUSE'` over company services: 26. `source-company-stripe` has no `__tests__`. (Note: on this machine `grep` is ugrep and `rg -L` means follow links; use `rg --files-without-match`.)

## Task 1 red, at `421500861`

`npx jest packages/plugins/source-ats-greenhouse/__tests__/greenhouse.service.spec.ts -t "Spec 10067"`: 2 failed. Title came back `'  Staff Engineer \n'`, department `' Platform '`; a whitespace-only department came back `'   '`.

Green: the shared plugin's suites (30 tests) and the 26 delegating company plugins (26 suites, 472 tests). The Harvest path (`processHarvestJob`) gets the same trim, so both paths agree; a third case in `greenhouse.harvest-scope.spec.ts` pins it (added after review).
