# Notes: 10064 — API small fixes and Dice's `expiresAt` on by default

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10064 |
| Last updated | 2026-12-11 |

## Red (T2), each at `90ed2f245`

| Case | Failure |
| --- | --- |
| Versioned cache keys (`cache.service.spec.ts`) | suite fails to run: `../../version` does not exist |
| `release-workflow.spec.ts` version literals | `apps/api/src/version.ts` missing; `openapi.ts` and the health controller hold `0.13.2` |
| `/analyze` completeness (`analyze-career-levels.integration.spec.ts`) | `body.completeness` undefined |
| 200,000 jobs (`jobs.service.spec.ts`) | `RangeError: Maximum call stack size exceeded` |
| Fractional page (`jobs.controller.spec.ts`) | `Expected: 1, Received: 1.5` |
| GraphQL keys (`jobs.resolver.cache-bound.spec.ts`) | 3 of 3 fail: the keys differ |
| Dice default (`dice.detail.spec.ts`, `dice.service.spec.ts`) | 6 fail: unset, empty and unreadable values read as off; the service sends none when unset |

## Green

The six API files: 273 passed. The Dice suites: 92 passed.

## Outside this repository

The washplant workspace's `trommel.env.example` (not a git repository) shows the new Dice default.
