# Spec 10051 — a plugin's warn prints once per window

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10051 |
| Status       | done |
| Area         | `apps/api/src/logging/scrape-aware-logger.ts`, `apps/api/src/main.ts` |
| Last updated | 2026-12-09 |

Plan 12 Phase 3, decision W1 ([plan](../../../docs/plans/completed/2026-12-09-plan-12-after-0-11-0.md); evidence in [findings](../../../docs/plans/completed/2026-12-09-plan-12-findings.md) §2). Line references are **read** at `8dee41886`.

## 1. Problem

- Run 61 counted 117 WARN lines in 10 searches. Most are plugins' own `logger.warn` lines, the same text on every search (StartupJobs 20, Glassdoor 10, jsonld 10).
- Spec 10045 demoted only a plugin's `error` inside a scrape (`ScrapeAwareLogger`), and left `warn` unchanged.
- A plugin warn cannot simply be demoted the same way. In a sample of 30, 9 were failures the fan-out sees only as `empty` (logged at debug), so the warn is their only trace. The egress guard's private-address line, the browser pool's reason and the robots.txt cost line also print inside a scrape (findings §2 §3).

## 2. Decisions

- **Repeat window:** `ScrapeAwareLogger.warn`, while `getScrapeContext()?.site` is set, keys each line on (site, logger context, formatted message). The first copy prints at warn. A repeat within the window prints at debug (nothing when debug is off). After the window the next copy prints at warn again and restarts it.
- **Window:** Spec 10044's `EVER_JOBS_LOG_REPEAT_MINUTES` (default 60; 0 turns the window off and every copy prints at warn). The logger is built in `main.ts` before `ConfigService` exists, so it reads the setting itself: an integer from 0 to `MAX_LOG_REPEAT_MINUTES` (10080), else 60 as `configuration.ts:86` falls back. `env-check.ts:110` already stops the boot on a value outside the range.
- **The key is the formatted line:** a string message is itself; any other message is its JSON (or `String(...)` when it cannot be serialised). A line with a varying part (a job id, a timestamp) is never collapsed, which is the safe direction.
- **Bound:** at most 2,000 keys. When full, expired keys go first; if none has expired, the oldest goes. A key that prints again moves to the end, so a constant line seen every search is the last to go.
- **Outside a scrape** (no site in the context) `warn` prints as `ConsoleLogger` does. `error` keeps Spec 10045's demotion; `log` and `debug` are unchanged.

## 3. Non-goals

- Demoting any warn outright (findings §2 option a).
- Buffering a scrape's warns until its diagnostic is known (option b).
- Changing any plugin (Q-166; plan 12 Phase 4 fixes StartupJobs and Glassdoor).

## 4. Test plan

In `apps/api/src/logging/__tests__/scrape-aware-logger.spec.ts`, shown failing at `8dee41886` first:
- the first copy prints at warn, a repeat within the window at debug;
- a different site, context or message prints at warn;
- two scrapes of the same site collapse;
- after the window a copy prints at warn again;
- a window of 0 prints every copy at warn;
- a warn outside a scrape context is untouched;
- a non-string message is keyed by its serialised text;
- at the bound, expired keys go first and the map stays within it;
- the setting reader: unset → 60, `0` → 0, out of range or not a number → 60.

Then `test:core`, the type check and `lint:docs`.

## 5. Records

`docs/UPGRADE_GUIDE.md` 0.12.0 (unreleased), the README settings row for `EVER_JOBS_LOG_REPEAT_MINUTES`, the washplant `trommel.env.example` and `.env.example` comments, an amended Spec 10045 row in `deviations.md` citing the Spec 10044 row, `docs/index.md`, `docs/log.md`. No API change.
