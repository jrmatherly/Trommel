# Tasks: 10025 — Expiry dates from Himalayas and bdjobs, and closing dates out of `datePosted`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10025 |
| Status       | done |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 4, Step 1): The spec folder; the parity decision for `expiresAt` and `descriptionComplete` (all three views); the Assay contract check; index and log rows; the line references re-checked at `88f832911`
- [x] Task 2 (Step 2): Tests shown failing first: the converter's cases; Himalayas `1801869014` → `2027-02-05T23:10:14.000Z` from its fixture; bdjobs `2026-10-24T00:00:00Z` → `2026-10-24T23:59:59.999Z`; varbi, tribepad, hireserve and applied send their closing date as `expiresAt` and `datePosted` null; `normalizeJobPost` keeps `expiresAt`; a DTO without it serialises without the key; MCP, CSV and manifest parity
- [x] Task 3 (Step 3): Implement (`JobPostDto.expiresAt`, `toExpiresAt`, the six plugins, MCP, CLI CSV, manifest, `apps/mcp/README.md`); records (`API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, deviations row, Q-160, plan 9 Phase 4 and Phase R's note); spec done
- [x] Task 4 (review): 0 blocker, 2 major, 6 minor, all applied. M1 applied and M2 hireserve (and the tribepad and varbi fallbacks) read the closing date through `parseCalendarDay`, without the host's time zone and day first; `toExpiresAt` leaves a year from 9000 unset (m3) and reads a lowercase `t` (m4); the dedup wording corrected in the changelog, upgrade guide, spec §2.5 and plan 9 (m1); plan 9 Phase R's Assay note gains the filter, sort and cleanup effects (m2); `tools.ts` indent (m5); spec §5 names `tools-expires-at.spec.ts` and `search_remote_jobs` is asserted (m6). The four ATS suites run under four time zones; commit `fix(plugin): closing dates read without the host's time zone, and UK dates as day first`
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`, the six plugins' suites, the touched `@ever-jobs/common` and `@ever-jobs/models` suites, the touched `apps/mcp` and `apps/cli` suites.
