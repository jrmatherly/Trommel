# Spec 10046 — Wellfound's remote locations; the location parser

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10046 |
| Status       | done |
| Area         | `source-wellfound` (`wellfound.parser.ts`), `@ever-jobs/common` (`utils/location-parser.ts`) |
| Last updated | 2026-12-08 |

Plan 11 Phase 10, decisions C1 and C2 ([plan](../../../docs/plans/completed/2026-12-08-plan-11-after-0-9-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-08-plan-11-findings.md) §4 item 2 and §7 A.2, Q-096). Line references are **read** at `32205b53e`.

## 1. Problem

- **Wellfound (C1).** Its listings name bare cities ("Austin", "San Jose"), which carry no country, so every Wellfound job reaches Assay with no country and passes Assay's US filter whatever it is open to. A remote listing also carries `acceptedRemoteLocationNames` (where a remote hire may live), which the plugin reads only to match a search place (`wellfound.parser.ts:753`).
- **The parser (C2, Q-096).** Measured at `32205b53e`:
  - `Austin - TX` gives `{ city: 'Austin', name: 'TX' }`: the state is lost.
  - `Pune - Maharashtra` gives `name: 'Maharashtra'`.
  - `New York, NY 10001` gives `name: '10001'`: the ZIP is read as a site name.

  The comma forms are right (`Austin, TX`, `Pune, Maharashtra`).

## 2. Upstream

Checked read-only on 2026-12-08 with the upstream-review driver (fetched to `6782fc666`): none of the 7 upstream commits since the last review (`6702b0bb5`) touches `location-parser.ts` or `parseLocationText`, and the bugs above reproduce here. So this is a fork change with a `deviations.md` row.

## 3. Decisions

### 3.1 Wellfound (C1)

- **Remote** is the job's own `isRemote`: `listing.remote`, a `remoteConfig.kind` of `REMOTE` or `REMOTE_ONLY`, or a location label that says remote (`wellfound.parser.ts`, `mapListing`). That is the flag Assay sees, and it covers `ONSITE_OR_REMOTE` listings that Wellfound marks `remote`.
- For a remote listing, `locations` is `parseLocationList([...locationNames-or-locations, ...accepted])`: the accepted names follow the site labels. An accepted name that gives neither a country nor a state ("Eastern Europe", "EMEA") is left out, because the parser would read it as a city (review finding). `location` (the primary) still comes from the site labels alone, so it does not move.
- This is a stated exception to findings §4's principle that eligibility countries are not job locations: a remote job's eligibility is the only place it has.
- **Measured on the 22 recorded listings** (`jobs-feed`, `role-location.p1`, `role-remote.p2`, all 2026-12-07): 9 have accepted names. 5 gain the United States; 1 gains the United States and Vietnam (its "Eastern Europe" is left out); 1 already had it ("United States" as its location name). The other 2 gain no country because their accepted names are a city and a state ("New York City, New York", "Atlanta, Georgia"), and the parser does not add a country to a state-only label. None loses a country, and the 13 on-site listings are unchanged.

### 3.2 The parser (C2)

- **A dash tail that names a subdivision.** In `parseCommaParts`, a label that is one part, `City - X`, is rewritten as `City, X` when X is:
  - a US state code or name (or territory) that is not also a country: `TX`, `WA`, `Texas`;
  - a name (longer than 3 characters) in the parser's region table, `NON_US_SUBDIVISIONS_BY_TAIL_CODE`, except Israel's list: `Maharashtra`, `Bavaria`, `Ontario`. Israel's district words (`Central`, `Northern`) and cities mean a region only beside an `IL` tail, so `Building 5 - Central` keeps its site name. Region names that are also city names (Berlin, Hamburg, Delhi, Bogotá, Buenos Aires, Jakarta, Panamá, the Emirates and others) are left out too, so `Mitte - Berlin` and `Sales - Dubai` keep `name` (0.11.0 release review).

  Only a one-part label: after a comma the dash names a site, so `Austin, TX - Central`, `Kansas City, MO - Kansas` and `Arlington, VA - Washington` keep city, state and site name (review finding: applying it to the last of several parts lost or replaced the state).

  The comma logic then decides, as it does for `Austin, TX`, including `EVER_JOBS_LOCATION_PREFER_US_STATE`.
- **A code that is also a country keeps today's dash reading.** `Toronto - CA` stays Canada and `Pune - IN` stays India. Rewriting them would read California and Indiana: new regressions for non-US labels, which C2 does not need. So `Atlanta - GA` stays Gabon and `Chicago - IL` stays Israel, as today; a later item can take them with evidence from Assay's samples.
- **Qualifiers and site names are untouched.** `London - Hybrid` and `Austin - Remote` gain no state (the qualifier rule runs first); `Chicago, IL - Atlas` keeps `name: 'Atlas'`.
- **ZIP codes.** A comma part that is a US state followed by a ZIP or ZIP+4 (`NY 10001`, `MA 02110-1234`) gives the state, and the ZIP goes to `postalCode` (the first such part only). `name` no longer holds it. Not covered, unchanged from before: a ZIP after a dash (`Austin - TX 78701`), a bare `NY 10001`, and street-address labels (`Suite 100, Austin, TX 78701` now gives city `Suite 100, Austin`, state TX, where the whole string was the city).
- **Expected outputs** (C2): `Austin - TX` gives city Austin, state TX; `New York, NY 10001` gives city New York, state NY, `postalCode` 10001, no `name`; `Pune - Maharashtra` gives city Pune, state Maharashtra.
- **Q-096's other two cases stay as they are:** `Remote - US` gives the United States with `text: 'US'`; `United States (Remote)` gives the United States with no `text`.

## 4. Contract

No shape change: `postalCode` is an existing `LocationDto` field. Assay's client reads `city`, `state` and `country` of `location` and `locations` (`assay/packages/jobs-api/src/types.ts:99-109`), so it sees the new states and countries. `dedupKey` changes once for jobs whose parsed state or country changes: Wellfound's remote jobs, and labels of the forms above. Recorded in `docs/API_CHANGELOG.md` and sent to Assay with the 0.11.0 notice.

## 5. Test plan

Shown failing at `32205b53e` first:
- `packages/common/__tests__/location-parser.q096.spec.ts`: C2's three expected outputs, `Austin - Texas`, ZIP+4 and a ZIP before a country; guards: `London - Hybrid` and `Austin - Remote` gain no state, `Toronto - CA` and `Pune - IN` keep their country, `Chicago, IL - Atlas` keeps its site name, and Q-096's other two cases.
- `packages/plugins/source-wellfound/__tests__/wellfound.remote-locations.spec.ts`: the 22 listings as §3.1 counts them.

Then `packages/common`, Wellfound's suite, every plugin whose `src/` calls the location parser (1,004 packages, 7 slices of 150 with `--maxWorkers=8`), the type check, `test:core`, `test:scripts` and `lint:docs`. The slice results are recorded in §6.

## 6. Results

- `packages/common`: 61 suites, 4,229 passed (5 skipped); the new Q-096 suite failed 5 of its first 10 cases at `32205b53e`. The review's guards (three `City, ST - <site>` labels, district words after a dash) failed on the first version and pass after the fix.
- Wellfound: 184 passed (the "Eastern Europe" guard failed on the first version). One existing expectation changed as designed: listing 5139920 (remote, accepted "United States") now ends its `locations` with `{ country: 'United States' }`. The new 11-test suite fails 6 at `32205b53e`.
- The 1,004 plugin packages whose `src/` calls the parser, 7 slices of up to 150 with `--maxWorkers=8`: 983 suites and 12,794 tests on the first version; after the review fix, run again, 983 suites and 12,801 tests, all passed. One suite failed, `source-ats-jobsoid/__tests__/jobsoid.location.spec.ts`, 4 cases of one test. It asserted that the shared parser alone gives `Pune - Maharashtra` no state, the Q-096 bug this spec fixes: Jobsoid's own `JOBSOID_LOCATION_HEURISTICS` (Spec 1689) worked around it. The test now uses `Milan - Milan`, a region the parser does not know, to show the heuristic is off. No other plugin fixture changed.
