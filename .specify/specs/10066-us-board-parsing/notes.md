# Notes: 10066 — US board parsing: SimplyHired remote and location, USAJobs job type, three service specs

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10066 |
| Last updated | 2026-12-11 |

## Red (T1), at `8e4c23bcb`

`npx jest --testPathPatterns 'packages/plugins/source-(simplyhired|usajobs|talroo|themuse)/' --testPathIgnorePatterns e2e-spec`: 4 failed, 22 passed.

| Case | Failure |
| --- | --- |
| SimplyHired card "Austin, TX", page says "remote control", no JSON-LD | `isRemote` true, expected false |
| SimplyHired card "Remote", JSON-LD without TELECOMMUTE | `isRemote` false, expected true |
| SimplyHired card "Austin, TX", detail fetch fails | `city` `'Austin, TX'`, expected `'Austin'` |
| USAJobs schedules 1, 2, 3, none | `jobType` `[null, null, null, null]`, expected `[[fulltime], [parttime], null, null]` |

Passed before the fix, kept as pins: a "Remote" card whose page has no JSON-LD (the page text said "remote"), a TELECOMMUTE posting on an "Austin, TX" card, `isRemote` null on USAJobs, the USAJobs 401 as `blocked`, and the talroo and themuse success and failure cases (those two boards' code is unchanged).

Baseline: with `source-talroo`, `source-themuse` and `source-usajobs` removed from `noServiceSpec` and the three new specs moved aside, `npx jest scripts/__tests__/plugin-registration.spec.ts` failed 1 test, "every source plugin has `__tests__/*.service.spec.ts`: no new offender", receiving those three ids.

## Review

Two reviewers on the staged diff: the `plugin-reviewer` subagent and a `jstack:j-agent` on Fable. Taken: the done status and log entry; USAJobs `mapJobType` reads a non-array `PositionSchedule` or a null entry as no schedule instead of throwing and dropping the job (one case red first: 2 of 4 jobs returned); two SimplyHired pins (a "Remote" card gives no location when the detail fetch fails; a card with no label leaves `isRemote` null); §4 and the upgrade guide name the "Remote" card and the no-label card. Not taken: "Hybrid remote" labels count as remote, which §2.1 specifies (`workFromHomeType` is a non-goal). Seen, not caused here: the four-suite run prints "A worker process has failed to exit gracefully"; the three new specs alone do not.

## Post-commit review (third reviewer, Opus, on `df437fc58`)

Verified that no consumer reads `isRemote: false` differently from `undefined` (Trommel reads it as `=== true` or truthy; Assay treats false as no evidence). Taken, red first (2 cases): "Remote in Austin, TX" gave `city` "Remote in Austin" (probed: `parseLocationText` keeps the head); the card now parses the place `matchRemoteInGeo` returns. USAJobs codes read through a `Map` with `String(code).trim()`, so " 1 " maps and "constructor" does not. The changelog line gained the detail-page qualifier. Not taken, out of this spec's scope (§3): the detail page's text-derived location still wins over the card's; the card's `workFromHomeType` is not sent; "Temporarily remote in X" keeps its head (`matchRemoteInGeo` starts at remote or hybrid).

## Fixtures

Synthetic, shaped from each service's types file and, for USAJobs, the documented search response (`PositionSchedule: [{ Name, Code }]`). They hold no captured data; no live request was sent.
