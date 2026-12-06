# Plan: 10014 — A search must name its sources

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10014 |
| Status       | in progress; every task done, closed once pushed with CI green |
| Last updated | 2026-12-06 |

The outline of [the spec](spec.md)'s work. The step-by-step plan is Phase B (Tasks B1 to B5) of [plan 7](../../../docs/plans/2026-12-06-plan-7-audit-follow-ups.md). Five commits in this order: the constant (B2), the MCP server (B3), the CLI (B3b), Assay's release (B4, in Assay), then the 400 (B5). B2, B3 and B3b change no API behaviour. B5 landed on `develop` before B4 was deployed, on the owner's word (spec §5); the release that carries it waits for B4.

## Risks

- A caller outside the four the spec lists that sends no selector gets a 400 after B5. `EVER_JOBS_EMPTY_SEARCH=allow` restores the old behaviour for one release.
- A plugin whose category metadata is missing or wrong makes the seven categories select less than today's default. B2's script test fails on it, and B2 fixes the metadata.
- Assay deployed after Trommel's B5 would fail every default full sync with a 400. The rollout order in spec §5 prevents it; the confirmation is recorded in `tasks.md` before B5 starts.
