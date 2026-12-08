# Spec 10025 — Expiry dates from Himalayas and bdjobs, and closing dates out of `datePosted`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10025 |
| Status       | done |
| Area         | `@ever-jobs/models` (`JobPostDto`), `@ever-jobs/common` (`converters/`), plugins `source-himalayas`, `source-bdjobs`, `source-ats-varbi`, `source-ats-tribepad`, `source-ats-hireserve`, `source-ats-applied`, `apps/mcp`, `apps/cli`, `tool_manifest.json`, API response contract with Assay |
| Last updated | 2026-12-08 |

Plan 9 Phase 4 ([`docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md`](../../../docs/plans/completed/2026-12-08-plan-9-after-0-7-0.md)), decision E5. The posting-time fields come from Spec [1696](../1696-posted-time-precision/spec.md); `descriptionComplete` from Spec [10015](../10015-description-complete/spec.md). Line references are **read** at `88f832911`; Assay's at its working tree on 2026-12-08.

## 1. Problem

Assay has an `expires_at` column, shows an "Expired" badge when it has passed (`assay/apps/web/lib/freshness.ts:51-54`) and counts such rows in its cleanup (`assay/packages/triggers/src/work/cleanup.ts:161`), but Trommel sends no expiry, so the column is always null. Two sources carry a real one and drop it:

- **Himalayas** sends `expiryDate`, epoch seconds (`packages/plugins/source-himalayas/src/himalayas.types.ts:22`), on every job; `mapJob` reads `pubDate` (`himalayas.service.ts:131-138`) and ignores it. The fixture `__tests__/fixtures/jobs-api.offset-0.2026-12-08.json:47` has `1801869014`. About 7.6 % of Assay's rows are Himalayas (plan 9 E5).
- **bdjobs** sends `deadlineDB`, the apply-by date as midnight UTC (`packages/plugins/source-bdjobs/src/bdjobs.types.ts:18`; `"2026-10-24T00:00:00Z"` in `__tests__/fixtures/bdjobs-search-page1.json:12`); `mapListItem` (`bdjobs.parse.ts:515-547`) ignores it.

Four ATS plugins put the application **closing** date into `datePosted`, so their jobs claim a posting date in the future:

- **varbi**: `datePosted: this.parseDate(job.application_deadline ?? job.applicationDeadline)` (`varbi.service.ts:270`), from the list page's "ends" cell (`:194,202`).
- **tribepad**: `const datePosted = this.parseDate(closingDateStr)` (`tribepad.service.ts:417-418`), from the `fa-calendar-times` chip or the detail page's `fa-calendar-check` line.
- **hireserve**: `datePosted: this.parseDate(detail.closingDate)` (`hireserve.service.ts:394`), from the detail page's "Closing Date" / "Apply by" line (`:335`).
- **applied**: `const datePosted = this.parseClosingDate(detail?.closingDateRaw)` (`applied.service.ts:441`); the method's own comment says the page shows the closing date, not the posting date (`:550-553`).

None of the four reads a posting date anywhere (read: their list and detail parsers), so `datePosted` becomes null for them.

## 2. Contract

### 2.1 `JobPostDto.expiresAt`

`JobPostDto` gains one optional field, after the posting-time fields:

```ts
/** When the posting stops taking applications, ISO-8601 UTC instant (`...Z`), as `datePostedAt`.
 *  Present only when the source gives one (Spec 10025). */
expiresAt?: string | null;
```

- Always a `Date.prototype.toISOString()` value: `YYYY-MM-DDTHH:mm:ss.sssZ`.
- Additive. It appears in REST JSON and NDJSON responses (both serialise the DTO with `JSON.stringify`). A job whose plugin does not set it carries no `expiresAt` key: plugins set it with a conditional spread. GraphQL's `JobPostGql` is unchanged.
- `normalizeJobPost` (`packages/common/src/utils/job-post-normalize.ts`) copies every field it does not clean, so the value passes through it unchanged.
- Nothing in Trommel reads it: no sort, filter, dedup or cache key uses it.

### 2.2 The converter `toExpiresAt`

In `packages/common/src/converters/expires-at.ts`, beside `posted-time.ts`, exported from the converters index:

```ts
export interface ExpiresAtOptions {
  /** Read the value's calendar day only and end it at 23:59:59.999Z (an apply-by date sent as midnight). */
  dateOnly?: boolean;
}
export function toExpiresAt(value: unknown, opts?: ExpiresAtOptions): string | undefined;
```

| Input | Result |
| --- | --- |
| ISO date-time with `Z` or a `±hh[:mm]` offset | that instant in `Z` |
| ISO date-time without a zone | read as UTC |
| `YYYY-MM-DD` | that day's `23:59:59.999Z` |
| any accepted value with `dateOnly: true` | the day as written (a string's `YYYY-MM-DD`, a number's UTC day), `23:59:59.999Z` |
| finite number | epoch: below `1e11` seconds (× 1000), else milliseconds |
| anything else (null, `''`, a `Date`, a numeric string, `"Oct 24, 2026"`, an impossible calendar date or time, an instant before 2000-01-01 or from the year 9000 on, `NaN`) | `undefined` |

- Pure and total: it never throws.
- A date-only value ends **late rather than early**: an applicant is never told a posting closed while it was still open. For bdjobs this is 05:59 the next morning in Dhaka (UTC+6), accepted (plan 9 E5).
- The separator between date and time is `T`, `t` or a space (RFC 3339 allows the lowercase `t`).
- An expiry is in the future by nature, so the only upper bound is the year 9000: from it on a date is a "never expires" placeholder (`9999-12-31`), not a deadline, and is left unset (review m3; this also keeps every value inside the `Date` range). No lower bound beyond 2000-01-01: a passed expiry is real information (Assay shows "Expired").

### 2.3 The sources

- **Himalayas**: `expiresAt` from `toExpiresAt(raw.expiryDate)`. `1801869014` → `2027-02-05T23:10:14.000Z`.
- **bdjobs**: `expiresAt` from `toExpiresAt(item.deadlineDB, { dateOnly: true })` in `mapListItem`. `2026-10-24T00:00:00Z` → `2026-10-24T23:59:59.999Z`. The human `deadline` (`'Oct 24, 2026'`) and the legacy HTML path are not read: `deadlineDB` is on every API row.
- **varbi, tribepad, hireserve, applied**: `datePosted: null`; the date each parser already reads (a `YYYY-MM-DD`) goes through `toExpiresAt` and becomes `expiresAt` at that day's `23:59:59.999Z`. Hireserve's internal `HireserveJob.datePosted` is renamed `closingDate`.
- **The four parsers read the day from the text alone** (review M1, M2). Before, applied and hireserve built the day with `new Date(text)`, which reads a free-text date at the host's local midnight, so on a host east of UTC (`TZ=Asia/Dhaka`) the closing date and `expiresAt` came out a day early, against §2.2's "late rather than early"; and V8 reads `05/01/2027` month first, while hireserve is a UK board (5 January). Tribepad and varbi kept a `new Date(value)` fallback with the same dependence. All four now call `parseCalendarDay(text)` in `@ever-jobs/common` (`converters/calendar-day.ts`), which returns the first `YYYY-MM-DD` it finds, trying in order: ISO `YYYY-MM-DD`; `DD/MM/YYYY` or `DD/MM/YY` (day first, `YY` is `20YY`); `D[st|nd|rd|th] Month YYYY` (an optional weekday before it); `Month D[st|nd|rd|th], YYYY`. Month names are English, full or three letters (and `Sept`), any case. An impossible day, an unknown month or anything else is `null`, so the job has no `expiresAt`. Hireserve still refuses a relative value (`in 3 days`) first; applied still strips its `Closes`, time and zone preamble first.

### 2.4 Parity: MCP, CLI CSV and the tool manifest (decided with `descriptionComplete`)

Plan 8 (Spec 10015) added `descriptionComplete` to the REST and NDJSON responses only. It did not decide the other three views: §5's non-goals name GraphQL alone, and the MCP mapping, the CLI CSV and `tool_manifest.json` were left out without a recorded reason. Spec 1696 set the precedent for a new `JobPostDto` field a reader acts on: it reached the MCP results, the CSV (appended columns) and the manifest's output schema in the same spec.

**Decision: add both fields to all three views.** `expiresAt` is an apply-by date a person or an agent reads directly; `descriptionComplete` tells an MCP caller whether `full_description` is the posting's whole text and a CSV reader whether `description` is a snippet. Both are optional and additive everywhere, so no existing reader breaks.

- **MCP** (`apps/mcp/src/tools.ts`): `search_jobs`, `search_remote_jobs` and `get_job_details` results gain `expires_at` (string) and `description_complete` (boolean), after the posting-time keys, each present only when the API sent it (as `postedTimeDetail` does for `date_posted_at`). `apps/mcp/README.md` lists them.
- **CLI CSV** (`apps/cli/src/commands/search.command.ts` `toCsv`): two columns appended after `datePostedBasis`: `expiresAt`, `descriptionComplete` (empty when unset; `true`/`false` otherwise). Every earlier column keeps its position. The table and summary formats are unchanged.
- **`tool_manifest.json`** `output_schema.jobs.items.properties`: `descriptionComplete` (boolean) and `expiresAt` (string, `date-time`), each with a one-line description.

### 2.5 What follows for a client

- **Sort.** `JobsService` sorts by site name first and then by `postedSortKey`, newest first (`apps/api/src/jobs/jobs.service.ts:1325-1330`); a null `datePosted` gives `0`. Every varbi, tribepad, hireserve and applied job now has a null `datePosted`, so within each of these sites the jobs no longer follow their closing date (the latest first); the stable sort keeps the order the source listed them in. Other sites are not affected, and each site's block keeps its place.
- **Dedup.** The aggregator keeps the first job of each cluster in that order (`apps/api/src/jobs/jobs.aggregator.ts:595-625`), so across sources the job kept is the one whose site name sorts first, as before: no date takes part. Only a cluster holding two jobs of the same one of these four sites keeps a different job: the one the source listed first, where it was the one with the latest closing date. Ids, `dedupKey` and `canonicalKey` are unchanged. (The first version of this section said these jobs could lose a cluster to a dated duplicate from another source; review m1 corrected it against the code.)
- **Assay.** A null `datePosted` shows as "Date unknown" (`freshness.ts:56-57`) instead of a future posted date (which computed a negative age and read as "Fresh"); an `expiresAt` in the past shows "Expired" (`:51-54`).

### 2.6 Contract check with Assay (washplant `CLAUDE.md`, "The one contract between them")

Read 2026-12-08, Assay not changed:

- `assay/packages/jobs-api/src/types.ts:123` already has `expiresAt?: string`, parsed by `optStr` (`:203`); `descriptionComplete` is at `:120`. `stream.ts` and `ndjson.ts` pass the job object through.
- `assay/packages/triggers/src/map-job.ts:56` maps `expiresAt: safeDate(dto.expiresAt)`; `safeDate` (`:84-89`) is `new Date(value)` with a `NaN` check, so a `Z` instant parses exactly (`map-job.test.ts:459-462` covers `"...Z"`).
- **A value that disappears on a later run.** `expires_at` is an ordinary upsert column (`assay/packages/triggers/src/ingest/job-store.ts:200`, in the compared column list), so a run that sends no `expiresAt` writes null over a stored date. Himalayas and bdjobs send one on every row, so their values are stable. Dice is left out for this reason (§3).
- **Cleanup.** Assay's cleanup counts `expires_at IS NOT NULL AND expires_at < now` as expired (`cleanup.ts:21,161`); `JOBS_CLEANUP_MODE` defaults to `dry-run`. With this spec deployed, `delete` would remove Himalayas and bdjobs rows past their expiry. Plan 9 Phase 4 Step 3: keep `dry-run` until Assay's Best-for-me "not expired" filter exists (Assay's call). (Release review, 2026-12-08: that filter already shipped in Assay `v0.3.14`, `a6c7945`; the mode is Assay's call.) The note for the Assay session goes into plan 9 Phase R.

## 3. Non-goals

- **Dice `expiresAt`.** Only detail-fetched Dice jobs carry it, so Assay's column would flip between a date and null run to run until Assay keeps a stored expiry when a run sends none. Recorded as Q-160.
- **SimplifyJobs.** Its `validThrough` is generated at page load, not a real expiry.
- `jobUrlFetchedAt` on the detail phases (nothing reads it while liveness is off).
- A GraphQL field; a request filter or sort on `expiresAt`; dropping expired jobs.
- Reading other date formats in the four ATS plugins than §2.3 lists (a localised month name, `MM/DD/YYYY`).
- Reading a posting date the four ATS plugins do not already parse (none of their pages, as parsed, carries one).
- The CLI's table and summary formats.

## 4. Contracts

- `@ever-jobs/models`: `JobPostDto.expiresAt?: string | null`.
- `@ever-jobs/common`: `toExpiresAt(value, opts?)`, `ExpiresAtOptions`; `parseCalendarDay(text)` (review M1, M2).
- REST JSON and NDJSON: `expiresAt` on Himalayas and bdjobs jobs and on varbi, tribepad, hireserve and applied jobs that show a closing date; `datePosted` null on those four.
- MCP: `expires_at`, `description_complete`. CLI CSV: columns `expiresAt`, `descriptionComplete` appended. `tool_manifest.json`: both in the output schema.

## 5. Test plan

No live host; fixtures and HTML strings only.

- `packages/common/__tests__/expires-at.spec.ts` (new): a zoned time converts to `Z` (`2026-10-24T08:00:00+06:00` → `2026-10-24T02:00:00.000Z`); a time without a zone is read as UTC; `YYYY-MM-DD` → `23:59:59.999Z`; `dateOnly` on `2026-10-24T00:00:00Z` → `2026-10-24T23:59:59.999Z` and on epoch seconds → that UTC day's end; epoch seconds and milliseconds; anything else (null, undefined, `''`, `'Oct 24, 2026'`, `'1801869014'`, a `Date`, `NaN`, `Infinity`, `'2026-02-30'`, `'2026-10-24T25:00:00Z'`, `-1`, an object, `8.64e15`, `'9999-12-31'`, `'9000-01-01T00:00:00Z'`) → `undefined`; `'8999-12-31'` is kept; a lowercase `t` separator is read (review m3, m4).
- `packages/common/__tests__/calendar-day.spec.ts` (new, review M1, M2): ISO, `05/01/2027` → `2027-01-05`, `5/1/27`, `7th Jun 2027`, `15 January 2027`, `Friday 1st Sept 2027`, `June 7, 2027`, `29 February 2028`; `null` for `31/02/2027`, `13/13/2027`, `29 February 2027`, an unknown month, a month without a day, free text.
- `packages/plugins/source-himalayas/__tests__/himalayas.service.spec.ts`: the fixture's job with `expiryDate: 1801869014` maps to `expiresAt: '2027-02-05T23:10:14.000Z'`; a job without `expiryDate` has no `expiresAt` key.
- `packages/plugins/source-bdjobs/__tests__/bdjobs.parse.spec.ts`: `mapListItem(item('1537681'))` has `expiresAt: '2026-10-24T23:59:59.999Z'`; a row without `deadlineDB` has no key.
- One new focused spec per ATS plugin (`varbi.expires-at.spec.ts`, `tribepad.expires-at.spec.ts`, `hireserve.expires-at.spec.ts`, `applied.expires-at.spec.ts`), driving each service's mapping from an HTML string: the closing date is `expiresAt` at `23:59:59.999Z` and `datePosted` is null; a job without a closing date has neither. Review M1, M2 add: applied `7th Jun 2027`, `June 7, 2027`, ISO and `31st December 2027` → that day, an unknown month or `31st Feb` → no `expiresAt`; hireserve `15 January 2027`, `15th January 2027`, `Friday 15th Jan 2027`, `05/01/2027` → `2027-01-05`, ISO, and `31/02/2027`, `13/13/2027`, free text, `in 3 days` → no `expiresAt`; tribepad `31 January 2027` and ISO, and `Ongoing`, `31/02/27` → no `expiresAt`. The four suites run under `TZ=UTC`, `Asia/Dhaka`, `Pacific/Kiritimati` and `America/Los_Angeles`. They are not `*.service.spec.ts` (a service spec must also assert a diagnostic, `scripts/__tests__/plugin-registration.spec.ts:284-287`), so `plugin-rules-baseline.json`'s `noServiceSpec` list is unchanged.
- `packages/models/__tests__/job-post-expires-at.spec.ts` (new): the DTO keeps `expiresAt` through `JSON.stringify`; a DTO built without it serialises without the key.
- `packages/common/__tests__/job-post-normalize.spec.ts`: `normalizeJobPost` keeps `expiresAt`.
- `apps/mcp/__tests__/tools-expires-at.spec.ts` (new): `expires_at` and `description_complete` in `search_jobs`, `search_remote_jobs` (it maps through the same `runJobSearch`) and `get_job_details` when the API sent them, absent otherwise; `apps/mcp/__tests__/tool-manifest.spec.ts`: the manifest lists both.
- `apps/cli/__tests__/search-posted-time.command.spec.ts` and `search-filters.command.spec.ts`: the CSV header ends with `expiresAt,descriptionComplete`, earlier columns unchanged, values filled.
- The new tests fail on `88f832911` (shown in the implementation's report). The DTO and normalize tests pass before the field exists (SWC does not type-check); the type check fails on `expiresAt` as an excess property before it and passes after.
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`, the six plugins' suites, the touched `@ever-jobs/common` and `@ever-jobs/models` suites, `apps/mcp` and `apps/cli` suites touched.

## 6. Records

- `docs/API_CHANGELOG.md`: the additive fields (REST, NDJSON, MCP, CSV, manifest); the four ATS plugins' `datePosted` now null with the sort and dedup consequences (§2.5); ids unchanged.
- `docs/UPGRADE_GUIDE.md` 0.8.0: the same for an operator and a client, with Assay's cleanup note.
- `docs/upstream-review/deviations.md`: one row for the field, the converter and the six plugins (the ATS four's `datePosted` change differs from upstream).
- `docs/questions.md` Q-160: "Dice `expiresAt` after Assay keeps a stored expiry when a run sends none".
- Plan 9 Phase 4 ticked; Phase R's note to the Assay session (values end in `Z`; Best-for-me's "not expired" filter shipped in Assay `v0.3.14`, so `JOBS_CLEANUP_MODE` is Assay's call; corrected by the release review).
