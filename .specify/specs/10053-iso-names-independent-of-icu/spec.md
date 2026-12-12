# Spec 10053 — country names that do not depend on the runtime's ICU

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10053 |
| Status       | done |
| Area         | `packages/common/src/utils/country-name.ts`, `location-parser.ts`; Lever, Rippling, Workday, Inhire, WTTJ, jobsbylevel |
| Last updated | 2026-12-09 |

Plan 12 Phase 5, decision D2 ([plan](../../../docs/plans/completed/2026-12-09-plan-12-after-0-11-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-09-plan-12-findings.md) §4 D). Line references are **read** at `7cf05ebd1`.

## 1. Problem

- Country names come from the runtime's CLDR data (`Intl.DisplayNames`). Among all 676 two-letter codes, ICU 79.1 and ICU 78.3 (CI's and the image's `node:26.14.0`) differ on three (measured, findings §4 D): `HM` "Heard & McDonald Islands" → "Heard Island & McDonald Islands"; `TF` "French Southern Territories" → "French Southern and Antarctic Lands"; `SH` "St. Helena" → "St. Helena, Ascension & Tristan da Cunha" (`SH` is already pinned in `ISO_DISPLAY_OVERRIDES`, `308776bb2`).
- For HM and TF the parser's display name, and so `dedupKey`, differs between the two runtimes, and neither runtime reads the other's spelling (`canonicalCountryName` gives null).
- `regionNameFromCode` (`country-name.ts:30`) applies no overrides. Lever, Rippling, Workday, Inhire, WTTJ and jobsbylevel call it for a job's `country`, so on ICU 79 an SH job gets the comma name, and CD, CG and MM get CLDR's spellings (`Congo - Kinshasa`, `Congo - Brazzaville`, `Myanmar (Burma)`), which do not survive a re-parse.

## 2. Decisions

- **Pin HM and TF** in `ISO_DISPLAY_OVERRIDES` to the ICU 78.3 names: `Heard & McDonald Islands`, `French Southern Territories`.
- **Accept both spellings:** `ISO_NAME_ALIASES` gains the ICU 79 spellings of HM and TF and the long SH name, with `&` and `and`, so each runtime reads the other's. The ICU 78.3 spellings resolve on ICU 79 through the pinned display names.
- **Move the overrides:** `ISO_DISPLAY_OVERRIDES` moves from `location-parser.ts` to `country-name.ts` (the parser imports that file; the reverse import would be a cycle) and is exported. A new export, `countryDisplayFromCode(code)`, returns the override or `regionNameFromCode(code)`.
- **The six plugins** call `countryDisplayFromCode` instead of `regionNameFromCode`. Lever, Rippling, Workday, Inhire and jobsbylevel send it as `country`: for CD, CG, MM and SH it becomes `DR Congo`, `Republic of the Congo`, `Myanmar` and `St. Helena`, the parser's names; HM and TF are the pinned names. WTTJ builds a name-to-code index from it for its location filter, which reads the parser's names, so those four countries now resolve there (final review; `wttj.query.spec.ts`).
- **Scope of the comma aliases:** the long SH name resolves through `canonicalCountryName` (the dedup path). `parseLocationText` splits a label at commas first, so `Jamestown, St. Helena, Ascension & Tristan da Cunha` still gets no country; that was so before too (final review).
- **`regionNameFromCode` stays raw.** The parser builds its name keys from the raw CLDR spelling (`regionNameCached`), so `Congo - Kinshasa` and `Myanmar (Burma)` still resolve.

### Contract

`country` changes once for jobs in CD, CG, MM or SH from the six plugins, and for HM or TF jobs on a runtime with ICU 79; `dedupKey` changes once for them. None of these appear in the recorded fixtures, and Assay's US-only sync drops them either way. A note to Assay.

## 3. Non-goals

D1, the `<City> - <code>` dash rule (moved to plan 12 Phase L by Assay's counts).

## 4. Test plan

`packages/common/__tests__/country-display-icu.spec.ts`, shown failing at `7cf05ebd1` first, with `Intl.DisplayNames` stubbed to each version's HM, SH and TF spellings and the module loaded fresh (`jest.isolateModules`):
- on both: `HM` and `TF` display the ICU 78.3 names; `canonicalCountryName` of either version's spelling gives that name; `parseLocationText('Port-aux-Français, French Southern and Antarctic Lands')` and the 78.3 form give the same country;
- `countryDisplayFromCode`: `SH` → `St. Helena`, `CD` → `DR Congo`, `CG` → `Republic of the Congo`, `MM` → `Myanmar`, `HM` and `TF` pinned, `FR` → `France`, `xx` and `null` → null;
- `regionNameFromCode` unchanged: `CD` → `Congo - Kinshasa`.

The six plugins' suites; the location-parser suites on ICU 78.3 (`mise exec node@26.14.0`) and ICU 79.1 (Homebrew `node`); `test:core`, the type check, `lint:docs`. `@ever-jobs/common` reaches every plugin: the slices are left to CI.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]`, `docs/UPGRADE_GUIDE.md` 0.12.0 (unreleased), a new `deviations.md` row (the upstream overrides table, Specs 1695 to 1700, its fork pins and its move), `docs/index.md`, `docs/log.md`, the note to Assay.
