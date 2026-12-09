# Plan: 10053 — country names that do not depend on the runtime's ICU

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10053 |
| Status       | done |
| Last updated | 2026-12-09 |

One commit, `feat: country names that do not depend on the runtime's ICU`: move and extend the overrides, add the aliases and `countryDisplayFromCode`, switch the six plugins, tests, records.

Risk: a plugin's expected `country` in its tests is CLDR's spelling for CD, CG or MM; such a test changes with the plugin, and the change is the point.
