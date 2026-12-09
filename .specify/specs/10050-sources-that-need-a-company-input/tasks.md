# Tasks: 10050 — sources that need a company input are not run without one

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10050 |
| Status       | done |
| Last updated | 2026-12-09 |

- [x] T1 — Red tests: `required-input`, `jobs.service` selection, both plugins, `source-log-level`.
- [x] T2 — Implementation: manifest field, helper, selection check, level function, both plugins. Accept: T1 green.
- [x] T3 — Baseline, `tool_manifest.json`, records; spec done. Accept: type check, `test:core`, `test:scripts`, `lint:docs`, the plugin and two plugin suites.
