# Plan: 10009 — An unreachable robots.txt gets its own reason

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10009 |
| Status       | in progress |
| Last updated | 2026-12-05 |

This is the outline of [the spec](spec.md)'s work, in landing order. Each task is one commit with tests first (the spec's test row fails, then the change makes it pass) and an independent read-only review before it. Spec 10007 shipped in `v0.2.0`; `respect` stays off in the deployment until a release carries this spec (Q-150), so no consumer sees an unreachable robots.txt as `robots_disallowed`.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Decision | 1 | The spec folder, Q-149, index and log rows | yes: Q-149 (decided 2026-12-05) |
| B. Code | 2, 3 | The error and its two throw sites; the reason, the breaker, the metric, Softy and SimplifyJobs in one commit so no state misreports | no |
| C. Docs and review | 4, 5 | Operator docs, changelog, deviations row; a whole-change review and the baseline | no |
| D. Push | 6 | On `origin` with CI green; the Assay session told the new reason exists | yes: the push |

## Packages touched

| Package | Files | Upstream's? |
| --- | --- | --- |
| `@ever-jobs/common` | `src/http/crawl/errors.ts` (the error, `robotsRefusalError`), `src/http/http-client.ts`, `src/browser/browser-pool.ts` (the throw sites), the index export | yes: deviations row |
| `@ever-jobs/models` | `src/dtos/scrape-diagnostics.dto.ts` (the reason, the code map, two lists) | yes: deviations row |
| `@ever-jobs/plugin` | `src/circuit-breaker/circuit-breaker.service.ts` (two neutral checks) | yes: deviations row |
| `apps/api` | `src/jobs/jobs.service.ts` (the metric branch), comments in `jobs.service.ts`, `search-completeness.ts` and `metrics.service.ts` | yes |
| plugins | `source-ats-softy` (`isRobotsRefusal`, the stop reason, the warning), `source-simplifyjobs` (the code on its error, the mapping, `allFailedDiagnostics`; the one change production sees with robots off) | yes |
| docs | `docs/CRAWL_POLICY.md` §12, §18, §20, §21; `docs/API_CHANGELOG.md`; `docs/upstream-review/deviations.md`; `docs/questions.md`; `docs/log.md`; `docs/index.md` | — |

## Order and why

Task 2 adds the error and its throw sites with nothing mapping the new code yet; it lands only together with Task 3, or Softy's `isFatal` turns an unreachable refusal into a fatal stop and `classifyScrapeError` reads `unknown`. So Tasks 2 and 3 are written tests-first in that order but committed as one commit.

## Risks

Spec §8.
