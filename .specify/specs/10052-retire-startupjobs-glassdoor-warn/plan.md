# Plan: 10052 — retire StartupJobs; Glassdoor's challenge warn at debug

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10052 |
| Status       | done |
| Last updated | 2026-12-09 |

One commit, `feat: retire startupjobs and log glassdoor's challenge warn at debug`: the retirement, the lists it leaves, the Glassdoor level, tests, records.

Risk: StartupJobs may answer again if Cloudflare relaxes the challenge. Then it leaves `RETIREMENTS` before 0.13.0 and the plan's fix applies.
