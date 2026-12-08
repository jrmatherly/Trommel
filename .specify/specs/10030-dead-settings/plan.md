# Plan: 10030 — `LOG_LEVEL` works; the five `DEFAULT_*` settings are removed

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10030 |
| Status       | draft |
| Last updated | 2026-12-08 |

The outline of [the spec](spec.md)'s work. Owner-approved 2026-12-08; ships in 0.9.0, no version bump. Commits in this order:

1. The spec (`docs(spec-10030): LOG_LEVEL works; the DEFAULT_* settings are removed`), with its `docs/index.md` row and `docs/log.md` entry.
2. `feat(api): LOG_LEVEL filters log levels; remove the DEFAULT_* settings`: `log-level-config.ts` (new), `main.ts`, `configuration.ts` (no `defaults`, no `logLevel`, `readNumber`), `env-check.ts` (`LOG_LEVEL` check, two `DEFAULT_*` checks gone, `warnRemovedSettings`); tests; the shipped files and docs of spec §2.4 and the records of §7; spec done.

The tests are written first, run on the spec commit and shown failing, then committed with the code in one commit (AGENTS.md §8 wants each commit green).

Packages touched: `apps/api` only.

## Risks

- **A deployment that sets `LOG_LEVEL=info` loses its debug lines.** Intended: the setting now does what it says. Compose's default becomes blank so an unedited compose deployment keeps every level; the k8s example keeps `info` (upstream's file, left unedited); the upgrade guide says so.
- **A deployment with a `LOG_LEVEL` value outside the five does not boot.** The message names the variable and the accepted values. Production sets none.
- **A deployment that sets a `DEFAULT_*` sees a new warning.** No behaviour changes for it.
