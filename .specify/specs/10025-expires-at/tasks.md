# Tasks: 10025 — Expiry dates from Himalayas and bdjobs, and closing dates out of `datePosted`

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10025 |
| Status       | draft |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 4, Step 1): The spec folder; the parity decision for `expiresAt` and `descriptionComplete` (all three views); the Assay contract check; index and log rows; the line references re-checked at `88f832911`
- [ ] Task 2 (Step 2): Tests shown failing first: the converter's cases; Himalayas `1801869014` → `2027-02-05T23:10:14.000Z` from its fixture; bdjobs `2026-10-24T00:00:00Z` → `2026-10-24T23:59:59.999Z`; varbi, tribepad, hireserve and applied send their closing date as `expiresAt` and `datePosted` null; `normalizeJobPost` keeps `expiresAt`; a DTO without it serialises without the key; MCP, CSV and manifest parity
- [ ] Task 3 (Step 3): Implement (`JobPostDto.expiresAt`, `toExpiresAt`, the six plugins, MCP, CLI CSV, manifest, `apps/mcp/README.md`); records (`API_CHANGELOG.md`, `UPGRADE_GUIDE.md` 0.8.0, deviations row, Q-160, plan 9 Phase 4 and Phase R's note); spec done
- Checks: type check, `npm run test:scripts`, `npm run lint:docs`, `npm run test:core`, the six plugins' suites, the touched `@ever-jobs/common` and `@ever-jobs/models` suites, the touched `apps/mcp` and `apps/cli` suites.
