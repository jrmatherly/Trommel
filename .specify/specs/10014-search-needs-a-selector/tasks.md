# Tasks: 10014 — A search must name its sources

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10014 |
| Status       | in progress; every task done, closed once pushed with CI green |
| Last updated | 2026-12-06 |

- [x] Task 1 (B1): The spec folder, index and log rows; the contract sent to the Assay session and its agreement recorded in the spec
- [x] Task 2 (B2): `DEFAULT_SEARCH_CATEGORIES` in `@ever-jobs/models`, with the script test that it selects today's default
- [x] Task 3 (B3): The MCP server sends the seven categories when it names no source
- [x] Task 4 (B3b): The CLI `search` command sends the seven categories with no `--site`
- [x] Task 5 (B4, Assay): Assay's full sync sends the seven categories, released and deployed; confirmed from Assay's report and the cluster's running image. Trommel `v0.6.0` is not tagged before this box is ticked
- [x] Task 6 (B5): A search that selects no source is a 400, with `EVER_JOBS_EMPTY_SEARCH`; records and docs
