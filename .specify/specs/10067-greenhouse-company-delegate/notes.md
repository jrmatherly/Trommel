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

## Task 2, at `f59751839`

- **Stripe.** A synthetic `stripe-jobs.json` (two jobs, Greenhouse board shape, entity-escaped content) and `stripe.service.spec.ts` (all fixture jobs mapped; a 503 is `fetch_error`). Out of `noServiceSpec`; it stays in `noMarketTag`.
- **Snapshot.** `ts-node ... scripts/greenhouse-identity-snapshot.ts`: `806 plugins, 2265 jobs`, 50 s wall. The plan expected at least 2,318 rows (the audit's figure). Measured: the sum of the `jobs` arrays in those 806 plugins' fixtures is also 2,265, and no plugin's snapshot differs from its fixture count, so every fixture job is covered. The audit's 2,318 is not reproducible from the committed fixtures.
- **Identity spec.** `npx jest scripts/__tests__/greenhouse-identity.spec.ts`: 807 passed (806 plugins and the count), 8 s. Under the 120 s limit, so no split. It handles only the old layout now; Task 3 adds the delegating layout with the codemod, since that layout does not exist yet.

Review (Opus) of Task 2: `tasks.md` had been emptied by my edit (fixed from HEAD). The snapshot now records the one board URL each plugin requests and fails on other than one request, so a rewrite that extracts the wrong slug (robinhood's board is `robinhoodjobs`) fails even though ids and `jobUrl` never depend on it. Rows sort by code unit, not `localeCompare`. Spec §2.2, §4 and §5 and the plan's 120 s fallback (separate files, not `it.concurrent`) corrected. Not taken: a URL assertion in stripe's own spec (the snapshot holds it).

## Task 3, Step 8 (old scaffolder out), at `df7e6f481`

`rg -n "scaffold-company-source|assemble-company-batch"` over `.ts`, `.json` and `.md`, outside the log, archived docs and old specs: the scaffolder and its spec, `assemble-company-batch.ts` and its spec (it imports the scaffolder's two types and writes the scaffolder's batch input, so it serves only that pipeline), a comment in `wire-company-source.ts` (kept: the other ATS scaffolders use it), the skill's line 38, and `docs/questions.md:3050` (history, left). Removed the four files; the comment and the skill now name the generic and the delegating scaffolders; deviations row added. `probe-company-source.ts` stays (the delegating probe also covers Greenhouse). Type check green after the removal.

## Task 3, Step 9 (converted-plugin mode), at `65a35b271`

Red: `npx jest scripts/__tests__/scaffold-ats-delegate-company-source.spec.ts -t "Spec 10067"`: 3 failed (doc comment, no description tag, no `segment=` assertion), 2 passed (pins). Green: the generator spec 31 passed.

Done differently from the plan: the descriptor's types are unchanged apart from `converted?: { docComment }`. The codemod fills `segment`, `industry`, `hq` and each board's `jobCount`, `verifiedAt` and `listings` with empty values, which a converted descriptor never prints, instead of making them optional (a wider type change for no output difference). The byte-identical guard is stronger than the plan's one snapshot: every committed Greenhouse delegate from the seeds (26) must equal `serviceFile` and `testFile` output exactly.

An empty `companyDomains` is emitted as `[]`; the registry reads `meta.companyDomains ?? []` (`plugin-registry.service.ts:41`), so it is the same as absent.
