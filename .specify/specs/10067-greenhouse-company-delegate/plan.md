# Plan: 10067 — Greenhouse company plugins delegate to the shared plugin

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10067 |
| Status       | done |
| Last updated | 2026-12-11 |

The step-by-step plan is plan 16 P7 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md)), Steps 1 to 14. Commits, in order: the trims; the snapshot (with stripe's tests); the old scaffolder out; the generator's converted mode; the rewrite (about 2,400 generated files); the host. Each lands green and alone.

Risk: high in volume, low per plugin. The snapshot test holds every fixture job's `id`, `site` and `jobUrl`; the shape list stops the codemod on any plugin a person has not read; the host change is one revertable commit.
