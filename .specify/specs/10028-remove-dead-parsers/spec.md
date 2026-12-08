# Spec 10028 — Remove BuiltIn's and Dribbble's dead parsers

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10028 |
| Status       | done |
| Area         | `packages/plugins/source-builtin`, `packages/plugins/source-dribbble` |
| Last updated | 2026-12-08 |

Plan 9 Phase 7 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)). Removes what [Spec 10016](../10016-builtin-path-search/spec.md) §4.6 and [Spec 10017](../10017-description-and-salary-fixes/spec.md) §4.3 marked `@deprecated` with removal target 0.8.0. Line references are **read** at `1e1e72329`.

## 1. Problem

0.7.0 kept two `__NEXT_DATA__` parsers that no live page reaches (Built In's and Dribbble's pages carry no `__NEXT_DATA__`, measured in Specs 10016 and 10017), marked for removal in 0.8.0:

- `packages/plugins/source-builtin/src/builtin.service.ts:244-261`: `BuiltInService.extractFromNextData`, a static method no path calls.
- `builtin.service.ts:263-340`: `BuiltInService.processJob`, read only by `extractFromNextData`.
- `packages/plugins/source-builtin/src/builtin.types.ts:6-33,35-46`: `BuiltInJob` and `BuiltInPageData`, the file's only content, read only by the two methods.
- `packages/plugins/source-builtin/src/builtin.constants.ts:114-124`: `BUILTIN_JOB_TYPES`, read only by `processJob`.
- `packages/plugins/source-dribbble/src/dribbble.service.ts:82-97`: `DribbbleService.extractFromNextData` (private). `scrape()` calls it first (`:65-73`) and falls back to `parseHtml` when it returns nothing, which it always does on the live page.
- `dribbble.service.ts:99-149`: `DribbbleService.processApiJob` (private), read only by `extractFromNextData`.
- `packages/plugins/source-dribbble/__tests__/dribbble.service.spec.ts:88-99`: "keeps the whole description on the `__NEXT_DATA__` path", the only test that reaches the Dribbble parser, fed a made-up page.

Nothing outside the two plugins names any of them: neither package's `index.ts` exports them (BuiltIn exports `BuiltInModule` and `BuiltInService`; the static methods go with the class only by reach), and no app, script, other plugin or test reads them (read: `grep -rn` for each name over the repository). The `processApiJob` methods in `source-ats-lever`, `source-ats-isolved` and `source-ats-workable` are unrelated private methods of the same name.

No other code carries removal target 0.8.0: the remaining `@deprecated` notes that name 0.8.0 (`naukri`, `joinrise`, `echojobs`) say "retired in 0.8.0" with removal target 0.9.0 (Spec 10022).

## 2. Contract

- The symbols in §1 are deleted, with `builtin.types.ts` (empty after it) and the imports that only they used (`LocationDto`, `JobType`, `stripHtmlTags` and the types import in `builtin.service.ts`; `CompensationInterval` and `stripHtmlTags` in `dribbble.service.ts`).
- Dribbble's `scrape()` parses the page with `parseHtml` directly. On a page without `__NEXT_DATA__` (every live page, and every dated fixture) its output is unchanged. A page that carried `__NEXT_DATA__` would now be read from its HTML cards instead of the JSON.
- Dribbble's file header stops naming `__NEXT_DATA__` extraction.
- BuiltIn's behaviour is unchanged: nothing called the removed code.

## 3. Non-goals

- Retired sources' code (naukri, joinrise, echojobs): removal target 0.9.0 (plan 9 Phase L).
- Any change to the card parsers, URLs, crawl policies or diagnostics of either plugin.
- The `hashCode` helper in Dribbble: `parseHtml` still uses it.

## 4. Test plan

A deletion: no new test. Before and after, `npx jest --testPathPatterns 'packages/plugins/source-(builtin|dribbble)/'`: before 2 suites, 29 tests; after 2 suites, 28 tests (the Dribbble `__NEXT_DATA__` case is deleted; every other test passes unchanged). Checks: type check, `npm run test:scripts`, `npm run lint:docs`.

## 5. Records

- `docs/upstream-review/deviations.md` rows 82 (BuiltIn) and 85 (Dribbble): "removed in 0.8.0" instead of "removal target 0.8.0".
- Spec 10016 §4.6 and Spec 10017 §4.3: amended, pointing here.
- Plan 9 Phase 7 ticked; its status line and the `docs/index.md` plan row say Phases 1–7 done.
- No operator- or client-visible change, so no `API_CHANGELOG.md`, `UPGRADE_GUIDE.md` or `.env.example` entry.
