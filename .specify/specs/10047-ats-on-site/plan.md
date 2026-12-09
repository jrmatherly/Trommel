# Plan: 10047 — ATS "On Site"

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10047 |
| Status       | done |
| Last updated | 2026-12-08 |

One commit, `feat: ATS adapters send On Site for an explicit on-site value`: the shared helper and its tests, then each adapter's failing tests and its call to the helper, then the delegating-board slice and the records.

Risk: Assay reads `On Site` before every other rule, so a wrong `On Site` hides a remote job. The helper sends it only when the structured value is explicit and nothing else on the job (derived work mode, `isRemote`, title, location text) says remote or hybrid.
