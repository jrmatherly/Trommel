# Tasks: 10022 — Retire naukri, joinrise and echojobs, and report a named source that is not registered

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10022 |
| Status       | done |
| Last updated | 2026-12-08 |

- [x] Task 1 (plan 9 Phase 1, Step 1): The spec folder, index and log rows; the line references re-checked at `c800d33d0`
- [x] Task 2 (Step 2): Tests: discovery skips the three and says why; `naukri` alone gives no jobs and one `not_registered` row; `naukri` plus a live source gives that source's jobs plus the row; a site disabled by env gets its own detail; no `problemSources` entry, `sourcesFailed` 0; the MCP drift test leaves retired ids out. Shown failing on `c800d33d0`
- [x] Task 3 (Step 3): `RETIRED_SOURCES` and `notRegisteredDetail`; discovery; the fan-out rows on both returns; the `not_registered` JSDoc; `@deprecated` on the three services; the MCP, CLI, config, manifest, README and docs lists; `API_CHANGELOG.md`, `UPGRADE_GUIDE.md`, `docs/CRAWL_POLICY.md`, Q-159, deviations row; spec done
- [x] Task 4 (review M1): a named site's `not_registered` row no longer makes a failed single-source search cacheable: `isNamedUnregisteredRow` next to `notRegisteredDetail`, set aside by `failedSingleSourceReason` while another source row remains; tests shown failing on `21ec4931a`. Review minors: changelog and README (cache hit, summary counts), the duplicate-site test, the plan and index status, the regional example
