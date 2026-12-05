# Plan: 10007 — Make robots.txt `respect` workable

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10007 |
| Status       | in progress |
| Last updated | 2026-12-05 |

This is the outline of [the spec](spec.md)'s work, in landing order. Each phase ends in a check, and each task is one commit with an independent read-only review before it (the owner's practice). Tests come first in each task: the spec's test row fails, then the change makes it pass.

## Phases

| Phase | Tasks | What it leaves | Needs the owner |
| --- | --- | --- | --- |
| A. Cache | 2, 3 | A 24 h robots cache, unreachable → disallow in `respect`, the last good copy kept up to 30 days | no |
| B. Breaker | 4, 5, 6 | The `robots_disallowed` reason, robots refusals neutral to the breaker, the refusal helpers and the metric status, Softy and SimplifyJobs reporting it, the five boards tested | no (Q-146 decided: B) |
| C. Deadline | 7 | The fan-out under a Crawl-delay measured in production order, and the starvation result | yes: the numbers, and whether they call for Spec 10008 (Q-147 decided: D) |
| D. Docs and review | 8, 9 | Operator docs, deviations rows, register, one whole-change review, the baseline | no |
| E. Push | 10 | The changes on `origin` with CI green; the home-cluster session told of the new defaults and the deadline to set, and the Assay session told of the new reason | yes, the push |

## Packages touched

| Package | Files | Upstream's? |
| --- | --- | --- |
| `@ever-jobs/common` | `src/http/crawl/robots.ts` | yes: deviations row |
| `@ever-jobs/models` | `src/dtos/scrape-diagnostics.dto.ts` (the reason, the crawl-code map, the refusal helpers, the actionable set) | yes: deviations row |
| `@ever-jobs/plugin` | `src/circuit-breaker/circuit-breaker.service.ts` | yes: deviations row |
| `apps/api` | `src/jobs/jobs.service.ts` (multi-location stop, metric status), comments in `src/jobs/search-completeness.ts`, `src/jobs/jobs.controller.ts` and `src/metrics/metrics.service.ts`, a new measurement spec | yes: deviations row |
| plugins | Softy and SimplifyJobs (their own robots detection); tests only for LinkedIn, Indeed, Glassdoor, Google and ZipRecruiter | yes: deviations rows |
| docs | `docs/CRAWL_POLICY.md`, `docs/API_CHANGELOG.md`, `docs/CRAWLER.md`, `.env.example`, Spec 10005 §4.4, `docs/questions.md`, `docs/log.md`, `docs/index.md`, the audit register | — |

## Risks

- **Neutral is not success.** A source refused by robots.txt never closes a half-open breaker. A breaker already open for another reason stays open until a real success, which is the intent.
- **A plugin that hand-builds `blocked` for a robots refusal.** It keeps reporting `blocked`, which still counts against its breaker. The 14 plugins that hand-build `blocked` were counted by regex, not traced; Softy and SimplifyJobs are the two known to detect robots themselves. A plugin that rethrows `new Error(msg)` with no `cause` drops the crawl code the same way.
- **Assay alarms on the new reason** as it does on `blocked`, until Assay lists it as a warning; the Assay session is told in Task 10.
- **The measurement uses stubs.** The recommended value comes from the 1 s run (about three minutes, behind an env flag); the 0.1 s run only checks the shape, because answer times and robots fetches do not scale. Stub answer times stand in for Lever's, which were not measured.
- **A cold start has no copy.** After a restart, one 5xx on a host's robots.txt refuses every source on it for 5 minutes, all 181 Lever sources for `api.lever.co`.
- **A stale copy hides a changed file.** A site that tightens its robots.txt while its server answers 5xx keeps its old rules for up to 30 days. RFC 9309 §2.4 allows it; the docs say so.
- **A multi-host scrape can mask a failure as neutral.** A plugin that meets a 502 and then a robots refusal in one scrape reports the refusal (`preferRefusalError` prefers push-back), and an empty result is then neutral where `blocked` counted. It needs two outcomes in one scrape; accepted.
- **The health endpoint does not show a robots refusal.** A source that robots.txt always refuses reads `closed` with no samples and no `lastError` in `/api/sources/health`, like an idle one; the search row, `by_reason`, the `robots_disallowed` metric status and a warning log show it. `docs/CRAWL_POLICY.md` §12 says so (Task 8).
- **The deadline is the operator's to set.** With `respect` on and the deadline left at 120 s, Lever sources past the deadline are cut as today; the docs and Spec 10005 §4.4 tie the two settings together.
