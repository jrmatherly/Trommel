# Plan: 10060 — jobindex: decode the RSS description before converting it

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10060 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 15 Task 4 ([plan](../../../docs/plans/completed/2026-12-11-plan-15-description-non-content.md)). It lands in plan 15's one commit with Spec 10059.

Packages touched: `packages/plugins/source-jobindex` (one source line, a new spec and fixture) and the plugin-rules baseline.

Risk: low. One decode before conversion; the plugin's other fields are unchanged. The one live request is named in spec §3.2.
