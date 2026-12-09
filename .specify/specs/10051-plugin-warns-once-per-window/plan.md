# Plan: 10051 — a plugin's warn prints once per window

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10051 |
| Status       | done |
| Last updated | 2026-12-09 |

One commit, `feat: print a plugin's warn once per window during a scrape`: `readLogRepeatMinutes` and the keyed `warn` override in `scrape-aware-logger.ts`, `main.ts` passes nothing new (the logger reads the environment), tests, records.

Risks:
- A failure a plugin reports only through a warn shows once an hour, not once a search. The 24 h checks read counts per reason, not raw WARN lines, so they lose nothing.
- Memory: the key map is bounded at 2,000 entries of short strings.
