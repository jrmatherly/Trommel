# Spec 10031 — keep every country a job is open to

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10031 |
| Status       | done |
| Area         | `packages/common` (`utils/location-parser.ts`), `packages/plugins/source-himalayas`, docs |
| Last updated | 2026-12-08 |

Plan 10 Phase 1, decisions L1 to L3 ([plan](../../../docs/plans/completed/2026-12-08-plan-10-markets-and-locations.md)). Asked for by the Assay session (its open-decisions R23, gate G13: a "US jobs only" sync filter that reads `locations[]`). Ships in 0.9.0; no version bump here. Line references are **read** at `3b38bfdb9`.

## 1. Problem

A job open to several countries reaches clients with only the first one.

1. **Himalayas** maps only the first entry of `locationRestrictions` (`packages/plugins/source-himalayas/src/himalayas.service.ts:126-129`): a job open to `["Brazil","United States"]` arrives as Brazil. Himalayas documents an empty list as "open to every country". Measured 2026-12-08 (two GETs to `https://himalayas.app/jobs/api?limit=20`): of 40 jobs, 35 name one country, 4 name lists of 27 or 52 European countries, 1 names none.
2. **`parseLocationList`** (`packages/common/src/utils/location-parser.ts`) collapses entries on a `city|state` key (`addEntry`, `:2021-2054`). An entry that names only a country has an empty key, so every later country-only entry is dropped. `["Canada","United States"]` returns `locations: [Canada]`. The existing connector splitter already splits "US or Canada", "USA / Canada", "USA & Canada" and "Remote (US & Canada)" into countries, and the dedup then throws away all but the first. Every plugin that sends an array of country names or such a text through the parser is affected, including Lever's `categories.allLocations` (about 181 company boards) and reliefweb.

Assay's filter will drop a job whose known countries exclude the US. A job open to the US and Canada that arrives as Canada only would be dropped wrongly.

## 2. Decisions

### 2.1 `parseLocationList` keeps every country-only entry

An entry with no city and no state is keyed by its country (`\u0000country|<label>`) instead of the empty `city|state` key, so `locations` and `labels` keep every distinct country. A repeated country (`["US","United States"]`) is still one entry.

### 2.2 `location` is exactly what it was

`parseLocationList().location` is computed from the entries the old dedup kept: a country-only entry that the old code would have dropped (any country-only entry after the first) is marked, and the merged-location step (`:2142-2210`) ignores marked entries. So `location` is byte-identical to today's for every input, including:

- `["Austin, TX","United States","Canada"]`: `{ city: "Austin, TX", country: "United States" }`, as today (an unmarked-only merge keeps the sole literal country);
- "Remote (US & Canada)" with `EVER_JOBS_LOCATION_REMOTE_CITY` on: `{ city: "Remote", country: "United States" }`, as today;
- where the old dedup kept one entry, `location` stays the same `LocationDto` instance as the corresponding entry of `locations` (today it is `locations[0]`, `:2191-2198`); plugins that set `parsed.locations[i].text` (`simplifyjobs.mapper.ts:186-190`) still change `location` with it.

The prototype's variant B (fall back to the first country only when there are no site labels) is not used: it changed `location` for a site plus two countries, dropped the remote-city country, and dropped `text`.

### 2.3 Himalayas sends every country

Each `locationRestrictions` entry becomes one `LocationDto({ country })` in `locations`, in the source's order; `location` is the first of them (the same instance). An empty or missing list keeps today's `location` without a country and sends no `locations`. No `countryCode`: no plugin sets it from a list of country names.

### 2.4 What changes for consumers (accepted)

- `locations` and `labels` gain entries for multi-country lists and texts, aligned with each other.
- **Job identity.** `canonicalJobId` and `dedupKey` are built from the sorted site triples in `locations` (`packages/common/src/canonical-key.ts:175-223`), so a non-remote job listed in several countries changes key once (`canada` becomes `canada;united states`); remote country-only jobs map to the `remote` bucket and keep theirs. Two sources that merged by accident (one sending `[Canada, US]`, one `Canada`) stop merging.
- **`toLocationObject` text fallback.** With `parseTextFallback`, it stamps city, state and country from a text only when the text parses to exactly one location (`packages/common/src/utils/location-object.ts:1328-1330`). "US or Canada" now parses to two, so comeet, gem and cornerstone (the plugins that pass `parseTextFallback`) no longer stamp the United States on such a job; its string path (`:1397`) pushes every entry into `locations`. More correct, and accepted.

## 3. Non-goals

- Splitting comma lists of countries ("USA, Canada" stays `{ city: "USA", country: "Canada" }`): plan 10 decision L4, Phase L.
- The single-plugin mappings that keep one country (usajobs, simplyhired, company-apple, wellfound) and JSON-LD `applicantLocationRequirements`: plan 10 Phase L.
- `countryCode` from country lists.

## 4. Deployment

No setting. Cached search results from before the deploy keep single-country `locations` until `CACHE_EXPIRY`; plan 10 Phase R flushes the search cache at the 0.9.0 deploy.

## 5. Contracts

- `parseLocationList(raw, opts)` keeps its signature and result shape (`location`, `locations`, `labels`, `remoteMentioned`, `workFromHomeType`). `locations` may hold more country-only entries; `location` is unchanged.
- `JobPostDto` shape unchanged. Himalayas jobs may carry `locations`.
- Assay (washplant `CLAUDE.md` contract): its jobs-api schema reads `locations` entries with `.passthrough()` and does not parse `perSource` (Assay session, code read 2026-12-08); more entries are accepted.

## 6. Test plan

Shown failing on `3b38bfdb9` first.

- `packages/common/__tests__/location-parser.spec.ts` (or the suite beside the parser): `["Canada","United States"]`, `["United States","Canada","Mexico"]`, `["New York, NY","Canada","United States"]`, and the texts "US or Canada", "USA / Canada", "USA & Canada", "Remote (US & Canada)", "Remote - US or Canada": `locations` holds every country and `labels` matches; `location` equals what the code returned before (asserted literally). `["Austin, TX","United States","Canada"]`: `location` keeps United States. "Remote (US & Canada)" with `emitRemoteCity`: `location` is `{ city: "Remote", country: "United States" }`. A one-entry legacy result: `location` is the same instance as its `locations` entry and keeps `text`. `["US","United States"]` stays one entry.
- `canonical-key` suite: a non-remote two-country job's key carries both countries; a remote one keeps `remote`.
- `location-object` suite: a `parseTextFallback` text "US or Canada" stamps no country and fills `locations` with both.
- Himalayas: a two-country job, a one-country job, an empty list.
- Every plugin that calls `parseLocationList`, in slices (the prototype ran 902 suites with no expectation changed), and `npm run test:core`.

## 7. Records

`docs/API_CHANGELOG.md` and `docs/UPGRADE_GUIDE.md` (0.9.0, unreleased): more `locations` entries; Himalayas sends every country; comeet, gem and cornerstone stop stamping a country from a multi-country text; `canonicalJobId`/`dedupKey` change once for non-remote multi-country jobs. `docs/upstream-review/deviations.md` rows for `location-parser.ts` and Himalayas. `docs/index.md`, `docs/log.md`.
