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

## Task 3, Steps 9b–11 (the codemod), at `af8f14d45`

**Red (Step 9b).** `npx jest scripts/__tests__/codemod-greenhouse-delegate.spec.ts`: first the suite failed to run (`Cannot find module '../codemod-greenhouse-delegate'`); with a stub `runCodemod` that throws, 6 failed of 6 (every case got `not implemented`; the unknown-shape case did not match `/unknown shape/`). Green: 6 passed, 12 s (the generated-spec case runs a child Jest).

**Shape list (Step 10).** `scripts/seeds/greenhouse-codemod-shapes.json`: 63 shapes over the 806 plugins, each read as its example's normalised source diffed against the main shape (`--shapes` lists hash, count and first plugin). What varies, with plugin counts per shape (a shape can show several): the main shape (622); title and department trimming only (57, 17, 16, 7, 5, 1); the slug spelled as the display name, so the normaliser marks it as the name (10; sweetgreen); the class name as log label (4, 2, 1, 1, 1); `companyDomains` set (4); `companyName` fixed to the display name with the main or a custom `jobUrl` fallback (gusto 5, attentive 2, and chime, circleci, duolingo, klaviyo, rampnetwork, toast, brex, zoominfo); a `boards.greenhouse.io/…?gh_jid=` fallback (faire 3; founders) or another (elastic); another `company_name` fallback (accuweather, aclu, acog, acp, acryldata, acurussolutions, beam, coalition, fubotv, honeycomb) or a trimmed one (amplitude, fivetran); the 26 without entity decoding in 24 shapes, one per custom `jobUrl` fallback (affirm and vercel share one, figma and mongodb another; robinhood's also carries the `robinhoodjobs` slug); and harrys, the main shape with an escaped quote in its name. The JSON gives each shape's description. Every shape makes one GET of the board and keeps id `<key>-<id>`, site `<key>` and `jobUrl` `absolute_url ?? <fallback>`. The audit's 59 clusters were not available; this list is measured, so it has 63 (the normaliser keeps log-label and name-spelling variants apart).

**Dry run (Step 11).** `806 to rewrite, 26 already delegate, 1 refused (stratolaunch), 0 unknown shape — dry run`. The dry run also runs the shared plugin on every fixture and checks the ids against the snapshot. After `--write` a second dry run prints `0 to rewrite, 832 already delegate, 1 refused (stratolaunch), 0 unknown shape`.

**Verification after `--write`.**
- `npx jest scripts/__tests__/greenhouse-identity.spec.ts`: 807 passed (806 plugins and the count), 11 s, now on the delegating layout. `greenhouse-identity-snapshot.ts --check`: `snapshot matches: 806 plugins, 2265 jobs`.
- `rg -l greenhouse …/src/*.service.ts | xargs rg --files-without-match "getScraper\("`: stratolaunch only (case-insensitive too, over 835 services).
- `git status --short -- packages/models packages/plugins/index.ts tsconfig.base.json jest.config.js packages/plugin/src/config/source-markets.ts`: empty; no `package.json`, `tsconfig.json`, `index.ts` or module file changed.
- `npm run test:scripts` (as `jest --testPathPatterns scripts/__tests__`): 1,313 passed in 36 suites. Type check (`tsconfig.typecheck.json`, 4 GB heap): exit 0, no output.
- Slices (`--maxWorkers=8`, `--testPathIgnorePatterns e2e-spec`): `source-company-a[a-l]` 124 suites, 1,981 tests; `a[m-z]` 111 suites, 1,632 tests; `b` 65 suites, 949 tests; `c` 141 suites, 1,932 tests; the 26 that already delegated 26 suites, 472 tests. All passed. The other 552 rewritten plugins' specs are left to CI's shards.

**Done differently.**
- The fixture trees are not committed as `.ts` files: Jest would collect a copied `*.spec.ts` and the type check would compile the copies. `scripts/__tests__/fixtures/codemod-greenhouse-tree.json` holds copies of acilearning, robinhood, genevatrading and stratolaunch's service, and the spec writes them to a temporary tree. The generated specs run there through a child Jest (`--roots <tree> --modulePaths <repo>/node_modules`).
- A plugin the codemod cannot read (no doc comment above the board URL, an id template other than `<key>-`, a `Site` value other than the key, an extra `@SourcePlugin` member) stops the run like an unknown shape; only stratolaunch is "refused".
- The first `[a-c]` run (442 plugins in one slice) failed one test: cloudflare's generated "board is gone (HTTP 404)" case got `blocked`, not `bad_input`. The generated spec's fake 404 put the URL in the error message, and `classifyScrapeError` reads `cloudflare` in a message as blocked; axios's real message has no URL. The generator's `notFound` now gives axios's message and keeps the URL on `err.config`; the 26 committed Greenhouse delegates' specs carry the same change (the byte-identical guard requires it), and the 806 were regenerated from a reset tree. The 59 generated specs of other backends still put the URL in the message; none of their board URLs contains a classifier keyword.
- `scripts/__tests__/plugin-job-url-hosts.spec.ts`'s non-vacuous floor for link assignments went from 1,400 to 650: the tree now has 746, since the 806 no longer set `jobUrl` themselves.
- `greenhouse-identity-snapshot.ts --check` runs the committed snapshot's keys, since no plugin is hand-rolled after the rewrite.

## Task 3 review (two reviewers, 2026-12-11)

- **Fable.** Replayed the codemod from `git archive HEAD packages/plugins`: 806 / 26 / 1, and all 2,418 generated files byte-identical to the working tree, so the tree is the codemod's output with no hand edits. Shape census matches the seed (63 shapes). Loaded old and new side by side for all 806: metadata and class names equal; one board URL each, equal to the snapshot; each `<key>-boards.json` body deep-equals the old fixture. Read 23 shapes (every non-main shape with ≥ 5 plugins, robinhood, harrys): descriptions true. Found §4 understated the output change (all-806 `jobUrl` fallback, HTML descriptions, `atsId`/`atsType` and legitimacy, `workFromHomeType`, `offices`) and that its audit counts do not reproduce; §4 now carries the measured numbers. Deviations rows added. Taken: the snapshot script refuses to write an empty snapshot (after the rewrite it finds no hand-rolled plugin). Not taken: removing the one-shot codemod and its spec now (kept until Task 4 and the release, then a separate removal); regenerating other backends' specs for the `notFound` message (correct change, nothing pins them).
- **plugin-reviewer.** No rule breach in the 9 plugins it opened; registration files unchanged. Its points (empty `companyDomains`, constant company name, dropped filters) are in §4.
- **Known, left:** each rewritten service keeps its old doc comment (plan Step 10), and some of those comments describe the filters and fallbacks the delegate no longer has. A follow-up can trim them.

## Task 4 (host), at `99467d387`

Red: `greenhouse.service.spec.ts -t "documented Job Board"`: 1 failed (the request went to `api.greenhouse.io`). One scripted replace of `https://api.greenhouse.io/v1/boards` with `https://boards-api.greenhouse.io/v1/boards` in `GREENHOUSE_API_URL`, the generator's Greenhouse fixture URL, 832 `<key>-boards.json` files (806 rewritten and 26 earlier delegates) and the snapshot's 806 `url` values; the generator spec's two fixture-key assertions follow by hand (its probe record URL stays). 837 files. Left on the old host on purpose: stratolaunch (own client), the probes (they record what they requested), the one-shot codemod's reading of old sources and its test tree (they model the old plugins; its check of the recorded snapshot URL, its spec's two fixture keys and the already-delegating genevatrading fixture inside its test tree move with the snapshot, found by review: the codemod spec failed 5 cases until they did), `BUILTIN_HOST_POLICIES` (already holds both hosts at `defaults.ts:200-201`) and history in docs and old specs.
