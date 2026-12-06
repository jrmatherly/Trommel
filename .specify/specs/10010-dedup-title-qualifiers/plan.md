# Plan: 10010 — The merge gate keeps one board's differently qualified titles apart

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10010 |
| Status       | in progress |
| Last updated | 2026-12-05 |

The outline of [the spec](spec.md)'s work. One code commit, tests first (each test row fails, then the change makes it pass), reviewed before it lands. The change is inside the `dedup-hybrid` feature plugin; no contract, key or wire value moves.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Decision | 1 | Q-151 decided, the reproduction spec, this folder, index and log rows | yes: Q-151 (decided 2026-12-05) |
| B. Code | 2 | `titleQualifiersOf`, the rule, `profileKey`, `clusterDiscriminator`, tests T1 to T5 | no |
| C. Docs and review | 3 | The deviations row (it records that this revisits Spec 1724's non-goal), the API changelog line, a review, the baseline | no |
| D. Push | 4 | On `origin` with CI green | yes: the push |

## Packages touched

| Package | Files | Upstream's? |
| --- | --- | --- |
| `dedup-hybrid` | `src/merge-gate.ts`, `__tests__/dedup-merge-gate.spec.ts`, `__tests__/dedup-same-source.spec.ts` | yes: deviations row |
| `apps/api` | `src/jobs/__tests__/jobs.aggregator.merge-gate.spec.ts` (test only) | yes |
| docs | `docs/API_CHANGELOG.md`, `docs/upstream-review/deviations.md`, `docs/questions.md`, `docs/log.md`, `docs/index.md` | — |

## Risks

Spec §7.
