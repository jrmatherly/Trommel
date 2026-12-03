# Deviations from upstream

This repo is a fork of [`ever-co/ever-jobs`](https://github.com/ever-co/ever-jobs), started on 2026-12-03 from upstream `develop` at `6702b0bb`. It ports upstream changes one at a time and never merges (`.claude/skills/upstream-review/SKILL.md`).

This table holds the standing decisions that settle how an upstream change is classified. The `upstream-review` skill reads it before classifying. A new standing deviation gets a row. A row names where the decision is recorded, so a reviewer can check it instead of trusting the table.

| Upstream | Ours | Since | Verdict for an upstream change | Recorded in |
| --- | --- | --- | --- | --- |
| `CLAUDE.md` tells every session the user is absent, never to ask, and always to commit and push (the hourly unattended run) | `CLAUDE.md` imports `AGENTS.md` and describes interactive work. The unattended procedure is in `docs/runbooks/scheduled-run.md` | 2026-12-03 | ADAPT at most. A change to the unattended procedure goes to the runbook. A new rule about the code goes to `AGENTS.md` or `.claude/rules/`. | `CLAUDE.md`, `docs/runbooks/scheduled-run.md` |
| `CLAUDE.md` points at `AGENTS.md` in prose, so Claude Code never loaded it | `CLAUDE.md` starts with `@AGENTS.md` | 2026-12-03 | Keep the import on any port that touches `CLAUDE.md`. | `CLAUDE.md` line 1 |
| `.claude/` holds generated tool output (`ecc-tools.json`, `identity.json`, `homunculus/`, a generated `ever-jobs` skill with no frontmatter) | Removed. `.claude/` holds `settings.json`, `hooks/`, `rules/`, `agents/plugin-reviewer.md`, and the skills `new-source-plugin` and `upstream-review` | 2026-12-03 | SKIP upstream changes to the removed files. ADAPT at most for anything else under `.claude/`. | `.claude/` |
| The TypeScript-only rule is prose in `AGENTS.md` | Also enforced by a `PreToolUse` hook (`.claude/hooks/guard-source-files.sh`) | 2026-12-03 | Fork-only. If upstream adds non-TypeScript source under `apps/` or `packages/` outside `__tests__/fixtures/`, MONITOR and decide before porting. | `.claude/settings.json` |
| The four-place plugin registration rule is prose and a checklist | Enforced by `scripts/__tests__/plugin-registration.spec.ts`, which also fails on a plugin that imports another plugin or its own HTTP client, and on `console.log` in plugin source. `source-jobsdb` and `source-techcareers` were missing from `jest.config.js` and were added | 2026-12-03 | Fork-only test. An upstream plugin port must leave it green. `source-tesla-playwright` is deliberately not in `packages/plugins/index.ts` and is on the test's opt-in list. | the test file |
| `upstream` was this clone's `origin`, with a working push URL | The remote is named `upstream`, its push URL is dead (`no-push://upstream-is-read-only`), and pushing to it, merging it and pulling from it are denied in `.claude/settings.json` | 2026-12-03 | Fork-only. | `git config remote.upstream.pushurl`, the driver's `ensure_upstream` |
| No record of a fork | `docs/upstream-review/` (watermark, decision logs, this table) and a `Fork` section in `AGENTS.md` | 2026-12-03 | Fork-only. | this directory |

## Undecided

These are open. Until one is decided, an upstream change in its area is MONITOR, not SKIP.

| Question | Why it matters for a review |
| --- | --- |
| Does the fork run upstream's hourly unattended task? | It decides whether `docs/runbooks/scheduled-run.md` is live procedure or history, and whether `AGENTS.md` §8 "commit and push after every run" applies. |
| Does the fork keep upstream's deploy and publish workflows (`.github/workflows/deploy-do-prod.yml`, `docker-build-publish.yml`, `.deploy/k8s/`)? | They target upstream's cluster and registry. If the fork never deploys there, changes to them are SKIP. |
| Which spec-number band does the fork use? | `.specify/ranges.json` reserves 1 to 4999 for upstream and 5001 to 5999 for another fork. `npm run spec:next` and `npm run lint:docs` both read it. The fork needs its own row before it writes its first spec. |
| Does the fork keep the name "Ever Jobs" and the `@ever-jobs/*` package scope? | A rename would make every port need a rewrite step. The driver's `fork_paths` function is the place for one. |
| Does the Spec Kit rule (no code without a spec) apply to fork tooling under `.claude/` and `docs/upstream-review/`? | The agent configuration in this fork was changed without a spec. |
