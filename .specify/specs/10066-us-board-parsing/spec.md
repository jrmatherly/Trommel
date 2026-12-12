# Spec 10066 — US board parsing: SimplyHired remote and location, USAJobs job type, three service specs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10066 |
| Status       | done |
| Area         | `packages/plugins/source-simplyhired`, `source-usajobs`, `source-talroo`, `source-themuse`; `scripts/__tests__/fixtures/plugin-rules-baseline.json`; docs |
| Last updated | 2026-12-11 |

Plan 16 P6 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), findings F17 to F19). Every claim below was read at `8e4c23bcb` on 2026-12-11.

## 1. Problem

1. **F17: SimplyHired over-marks remote and puts the whole card label in `city`.** The detail parser sets `isRemote: posting?.remote ?? /\bremote\b/i.test(mainText)` (`simplyhired.service.ts:331`). `parseJobPostingLd` always returns `remote` as a boolean (`packages/common/src/utils/jsonld.ts`), so a page with JSON-LD is decided by the TELECOMMUTE flag, and a page without it is decided by any "remote" in the page text ("remote control", "remote monitoring"). The search card sets `location: new LocationDto({ city: label })` (`:243`), so "Austin, TX" becomes `city: 'Austin, TX'` whenever the detail page gives no location (a failed detail fetch, or a page without JSON-LD or a location line). The card never sets `isRemote`.
2. **F18: USAJobs sends no job type.** `mapJob` sets `jobType: null` (`usajobs.service.ts:242`). The search API documents `PositionSchedule: [{ Name, Code }]` on each `MatchedObjectDescriptor`; the types file does not declare it. `RemoteIndicator` is a request parameter only, so no response field tells remote.
3. **F19: three boards have no service spec.** usajobs, talroo and themuse have only crawl or e2e specs and sit in `noServiceSpec` in `scripts/__tests__/fixtures/plugin-rules-baseline.json`.

## 2. Scope

1. **SimplyHired card.** `parseHtml` parses the card's location label with `parseLocationText` from `@ever-jobs/common`: `isRemote` is its `remoteMentioned` (`/\bremote\b/i` on the label), and `location` is its `location` (null for an empty label), except that a label with a workplace head ("Remote in Austin, TX", "Hybrid remote in ...") parses only the place after it, found with `matchRemoteInGeo` from the same module. A card with no label leaves `isRemote` unset.
2. **SimplyHired detail.** `parseDetailHtml` sets `isRemote: posting?.remote ? true : null`. A JSON-LD TELECOMMUTE flag makes the job remote; page text never decides, and a non-TELECOMMUTE posting leaves the card's value in place (the merge is `detail.isRemote ?? job.isRemote`, `:278`). `?? null` is wrong here: `remote` is always a boolean, so a "Remote" card would turn false.
3. **USAJobs job type.** `UsaJobsDescriptor` gains `PositionSchedule?: Array<{ Name?: string; Code?: string }>`. `mapJob` maps codes, read as trimmed strings through a `Map` (so no prototype key matches): `'1'` is `JobType.FULL_TIME`, `'2'` is `JobType.PART_TIME`; codes 3 to 6 (Shift Work, Intermittent, Job Sharing, Multiple Schedules) and unknown codes map to nothing. `jobType` is the de-duplicated list in schedule order, or `null` when nothing maps. `isRemote` stays `null`.
4. **Service specs.** `__tests__/usajobs.service.spec.ts`, `talroo.service.spec.ts` and `themuse.service.spec.ts`, each with a synthetic JSON fixture under `__tests__/fixtures/` shaped from the service's types file (and, for USAJobs, the documented response). Each has a success case and a failure case that asserts `diagnostics.reason`. The three ids leave `noServiceSpec`.

## 3. Non-goals

- USAJobs `isRemote` or a US-preferred `PositionLocation` (open item C3, which waits on credentials and a captured payload).
- SimplyHired `workFromHomeType`, or any change to how the detail page reads location.
- talroo and themuse behaviour. Their specs pin what the code does today.
- A live request to any of the four boards.

## 4. Contracts

- SimplyHired: fewer jobs come back with `isRemote: true` (only a card labelled remote, or a TELECOMMUTE posting). A job whose card has a location label without "remote" and whose page has no TELECOMMUTE flag is `false` (was `true` when the page text said "remote"); with no label it is `null`. `location` from the card is parsed into `city`, `state` and `country` instead of the raw label in `city`; a card that says only "Remote" gives no location (was `city: 'Remote'`) unless `EVER_JOBS_LOCATION_REMOTE_CITY=true`. Both apply only when the detail page gives no location.
- USAJobs: a `PositionSchedule` that is not an array, or has a null entry, maps to nothing instead of dropping the job.
- USAJobs: `jobType` is `[FULL_TIME]` or `[PART_TIME]` (or both) when the schedule says so; otherwise `null` as before.
- No API, DTO or request change.

## 5. Test plan

Red first (notes):
- SimplyHired, through `scrape` with the search and detail pages mocked: a card "Austin, TX" whose detail page says "our remote control team" with no JSON-LD gives `isRemote` false; a card "Remote" with that page gives true, and also when the page has JSON-LD without TELECOMMUTE; a card "Austin, TX" with JSON-LD `jobLocationType: TELECOMMUTE` gives true; a card "Austin, TX" whose detail fetch fails gives `city` `'Austin'` and `state` `'TX'`.
- USAJobs, from a fixture: schedules `[{ Name: 'Full-Time', Code: '1' }]`, `[{ Code: '2' }]`, `[{ Code: '3' }]` and `[]` give `[FULL_TIME]`, `[PART_TIME]`, `null`, `null`; every job has `isRemote` null; a 401 gives `diagnostics.reason` `blocked`.
- talroo and themuse: one success case asserting `id`, `title`, `companyName`, `jobUrl` and `site` per fixture row, one failure case asserting `diagnostics.reason`.
- Baseline: with the three ids removed from `noServiceSpec` and no new specs, `plugin-registration.spec.ts` fails naming them.

Checks: `npx jest --testPathPatterns 'packages/plugins/source-(simplyhired|usajobs|talroo|themuse)/' --testPathIgnorePatterns e2e-spec`, type check, `test:core`, `test:scripts`, `lint:docs`, the `plugin-reviewer` subagent.
