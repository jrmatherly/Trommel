# Spec 10047 — ATS "On Site"

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10047 |
| Status       | done |
| Area         | `@ever-jobs/common` (`utils/work-mode.ts`), `source-ats-ashby`, `source-ats-lever`, `source-ats-rippling`, `source-ats-workday`, `source-ats-isolved` |
| Last updated | 2026-12-08 |

Plan 11 Phase 11, decision W1 (plan 9 E10) ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence and the seven rules in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §5 item 2). Line references are **read** at `b5f9aa16b`.

## 1. Problem

Five ATS adapters receive an explicit on-site value from the provider and drop it: Ashby (`workplaceType: 'OnSite'`, `ashby.service.ts:303-315`), Lever (`'onsite'`, `lever.service.ts:331-342`), Rippling (per-location `'ON_SITE'`, `rippling.service.ts:592-605`), Workday (free-text `remoteType`, `workday.service.ts:857-868`) and iSolved (`'Onsite'`, which sets only `isRemote`, `isolved.service.ts:240,319-330`). Their jobs reach Assay with no work mode, so Assay's work-mode facet reads them as unknown. These adapters back 456 company boards (220 Ashby, 181 Lever, 55 Workday delegations).

## 2. Contract

No change: `workFromHomeType` is a free `string | null` (`packages/models/src/dtos/job-post.dto.ts:108`), and 23 sources already send `On Site`. Assay maps `on site`, `onsite` and `on-site` to on-site in its **first** rule (`assay/packages/triggers/src/work-mode.ts:57-69`), before `isRemote` and before its own title, location and description rules. So an `On Site` Trommel sends wins over every inference Assay would make: it must be sent only when nothing else on the job says remote or hybrid.

## 3. Decisions

### 3.1 Shared helper (`packages/common/src/utils/work-mode.ts`)

- `ON_SITE_WORK_FROM_HOME_TYPE = 'On Site'`.
- `isOnSiteValue(value)`: true for an on-site token, whole value, any case, with an optional space, `-` or `_` between `on` and `site`: `OnSite`, `onsite`, `ON_SITE`, `Onsite`, `On Site`, `on-site`. Anything else is false (`unspecified`, `Field/Customer Site`, empty).
- `onSiteWorkFromHomeType(explicitOnSite, job)`, with `job` = `{ workFromHomeType, isRemote, title, locationText?, description? }`. It returns `'On Site'` only when all of these hold, and otherwise returns `job.workFromHomeType` unchanged:
  - `explicitOnSite` is true;
  - `workFromHomeType` is null: no remote or hybrid already derived from the structured field or the location text. This is findings rule 1, and it prevents `mergeWorkFromHomeType` turning On Site plus Remote into `Hybrid or Remote`;
  - `isRemote` is false (rule 2: never `On Site` with `isRemote: true`);
  - neither the title nor `locationText` contains the word `remote` or `hybrid` (W1: Assay reads both, after `workFromHomeType`);
  - the description has none of the hybrid or remote phrases Assay's description rule reads (`HYBRID_TEXT`, `REMOTE_TEXT` in `assay/packages/triggers/src/work-mode.ts`: "hybrid work model", "3 days a week in the office", "this is a fully remote role", "Location type: Hybrid"…). Assay's negations and boilerplate are not mirrored, so the guard errs towards withholding `On Site`. Bare "remote" in a description ("remote-first company") does not count, as in Assay. Added after review: without it an ATS on-site value would override a description Assay reads as hybrid today.

### 3.2 Adapters (each computes `explicitOnSite`, then calls the helper last)

| Adapter | `explicitOnSite` | Notes |
| --- | --- | --- |
| Ashby | `isOnSiteValue(job.workplaceType)` | `OnSite` |
| Lever | `isOnSiteValue(job.workplaceType)` | `onsite`; `unspecified` and a missing value give null (rule 6) |
| Rippling | at least one location carries a `workplaceType`, and every one that does is `isOnSiteValue` | Rule 3: mixed `ON_SITE` and `REMOTE` keeps `Remote`, mixed `ON_SITE` and `HYBRID` keeps `Hybrid`. The location text is each location's name, city and state plus the fallback labels, so a city "Remote" blocks `On Site` |
| Workday | `/^\s*(on[\s-]?site\|in[\s-]?office\|office[\s-]based)\b/i` on the `remoteType` the adapter already reads (`info?.remoteType ?? listing.remoteType`), the whole value (anchored at both ends) | Rule 4: hybrid and remote are checked first, as today, and in both the detail and the listing value; `Field/Customer Site`, `Onsite Flexible` and `On-site / Field` stay null |
| iSolved | `isOnSiteValue(apiJob.workplaceType)` | Rule 5: only when `isRemote` is false (the helper's rule); iSolved gains `workFromHomeType` only for this case, its other values unchanged |

Cached search results keep their old values until the TTL (rule 7); no flush.

Reach: 456 company boards delegate to these adapters and none rewrites `workFromHomeType` or `isRemote` after delegation (review). `source-company-aurora_tech` carries its own copy of the Ashby mapping and does not delegate, so it sends no `On Site`.

## 4. Test plan

Shown failing at `b5f9aa16b` first:
- `packages/common/__tests__/work-mode.spec.ts`: `isOnSiteValue` on the six spellings and on `unspecified`, `Field/Customer Site`, `''`, `null`; the helper's four conditions, each alone blocking `On Site`.
- Per adapter, in its service spec:
  - an explicit on-site value with no remote or hybrid signal gives `workFromHomeType: 'On Site'` and `isRemote: false`;
  - an explicit on-site value with "Remote" in the location text does not give `On Site`;
  - an explicit on-site value with "Remote" in the title does not give `On Site`;
  - no value (and Lever's `unspecified`) gives no `On Site`;
  - Rippling: every location on-site gives `On Site`; on-site plus remote keeps `Remote`; on-site plus hybrid keeps `Hybrid`;
  - Workday: `On-site` gives `On Site`; `Field/Customer Site`, `Onsite Flexible` and `On-site / Field` stay null; a `Hybrid` listing value with an `On-site` detail value gives no `On Site`;
  - a description with a hybrid phrase gives no `On Site` (Ashby, Rippling); a Rippling location whose city is "Remote" gives no `On Site`.
- Each negative case asserts the exact resulting value (for example `Remote` or null), so a merge into `Hybrid or Remote` would fail.

Then the five adapters' suites, a slice of the delegating company boards (Ashby, Lever, Workday), `packages/common`, the type check, `test:core`, `test:scripts`, `lint:docs`. `@ever-jobs/common` gains an export, so the remaining plugin suites are left to CI.

## 5. Records

`docs/API_CHANGELOG.md` `[Unreleased]` (`On Site` from five ATS sources), `docs/UPGRADE_GUIDE.md` 0.11.0, a `deviations.md` row (upstream adapters), `docs/index.md`, `docs/log.md`. Assay is told at 0.11.0 that `On Site` starts arriving from these.

## 6. Results

- The helper's suite: 30 tests, red before `work-mode.ts` existed.
- The five adapters, implemented by a fresh agent from this spec: one new test per adapter (the plain on-site case) failed before the change; no existing test changed.
- A fresh review (2 important) was checked against the code and applied: the description phrases and Rippling's city and state. Its minors too: exact values in the negative tests, iSolved's title case now reaches the helper ("Hybrid Wiring Lead"), Workday reads both values and anchors the whole value. Each fix's test was shown failing with the fix undone (6 tests).
- Five adapters plus the helper: 319 passed. Delegating company boards `source-company-[a-c]`: 441 suites, 4,560 tests passed (before the review fixes, which only narrow when `On Site` is sent).
