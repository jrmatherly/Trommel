# Plan: 10040 — credentials and the browser are checked before a search

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10040 |
| Status       | in progress |
| Last updated | 2026-12-08 |

Two commits:

1. `feat: skip keyed sources without credentials at selection` (G1): the manifest field, the skip and row, the startup line, the 14 plugins' declarations, their warnings removed.
2. `feat: probe for a browser once and skip browser steps without one` (P1): the pool probe, `isBrowserAvailable`, the fallback plugins.

Risk: a plugin whose credential has a default the plugin supplies itself would be skipped wrongly; each of the 14 was read and none has a default.
