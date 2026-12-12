# Spec 10061 — CI: block on the plugin unit suites and build the MCP image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10061 |
| Status       | done |
| Area         | `.github/workflows/ci.yml`; `scripts/__tests__/ci-workflow.spec.ts`; `scripts/__tests__/plugin-registration.spec.ts`; `docs/CI.md`; `docs/questions.md` (Q-160) |
| Last updated | 2026-12-11 |

Plan 16 P1 ([plan](../../../docs/plans/completed/2026-12-11-plan-16-after-0-13-2.md), findings F1 to F4 and F23). Every claim below was read at `2bccb632b` on 2026-12-11.

## 1. Problem

- **A red plugin suite cannot fail CI.** The `test-sources` job (`Test (Source Scrapers unit N/3)`, about 1,840 mocked plugin suites in three shards) carries a job-level `continue-on-error: true`. A failing shard leaves the run green, and the release gate (`.github/scripts/check-release.sh`) accepts any run whose conclusion is success. So a broken plugin can be tagged and released.
- **The flag's reason no longer holds.** The comments and `docs/CI.md` explain it by self-hosted ARC runners and an in-cluster `ci-builds` runner driven by `act`, which reads only step-level flags. This fork uses neither. Every job of CI run 48822484973 (`50810f882`, the newest finished push run when P1 started; 48844158096 on `2bccb632b` later passed the same way) ran on `ubuntu-latest` (runner labels read from the jobs API), and the commit has no `ci-builds` status (the combined status lists 0 contexts; the only check-run app is `github-actions`). The three unit shards passed in about 11 minutes each.
- **The MCP image is built only at release.** `.deploy/mcp/Dockerfile` is built by `release-image.yml` alone. CI's `docker` job builds the root `Dockerfile` only, so a broken MCP image is found when a tag is pushed, after the version is spent.
- **Nested plugin sources escape the registration rules.** `plugin-registration.spec.ts` reads each plugin's `src/` one level deep. No plugin nests a file today, but one that did would skip every source rule (no `console.log`, no sleep, no cross-plugin import, own HTTP client).
- **Q-160 has no Done line** although Spec 10029 is built and Assay reads Dice's `expiresAt` in production.

## 2. Scope

1. Delete the job-level `continue-on-error: true` from `test-sources`. After this a failing unit shard fails the run, and so the release gate.
2. Add a step `Build the MCP image` to the `docker` job, after `Build Docker image`: `docker build -f .deploy/mcp/Dockerfile --target runtime -t ever-jobs-mcp:ci .`.
3. Rewrite the comments that describe ARC runners, `ci-builds` and `act` (`ci.yml`, the install step in each job, the unit-shard sizing block, the live e2e step) to describe GitHub-hosted runners. Keep the facts that still hold: why the corpus is sharded, the 180-minute ceiling, the `vars.*` knobs that still exist in the YAML.
4. `plugin-registration.spec.ts` reads `src/` recursively (`readdirSync(src, { recursive: true })`, entries as strings, filtered to `.ts`).
5. `docs/CI.md`: drop the `ci-builds`/`act` paragraph and the act-specific notes; say the unit shards block and the `docker` job builds both images.
6. `docs/questions.md` Q-160: a **Done** line with the facts of plan 16 F23.

## 3. Non-goals

- Runners, shard count, worker counts, timeouts. The `vars.*` fallbacks stay as they are.
- The live jobs (`test-e2e`, `test-source-e2e`): they keep both their job-level and step-level flags, since they call sites we do not control.
- Pushing the MCP image from CI, or a health check of it. The build proves the Dockerfile and the workspace prune.

## 4. Contracts

- `ci.yml` job `test-sources` has no `continue-on-error`.
- `ci.yml` job `docker` has a step whose `run` matches `docker build -f .deploy/mcp/Dockerfile --target runtime `. Plan 16 P2 relies on it to check its MCP Dockerfile comment edit.
- No change to the API, the MCP server, any plugin or any image.

## 5. Test plan

- `scripts/__tests__/ci-workflow.spec.ts`, new `describe('ci.yml Test (Source Scrapers unit) and Docker jobs (Spec 10061)')`: the unit job has no `continue-on-error`; the `docker` job builds the MCP image. Both fail at `2bccb632b` (output in `notes.md`).
- `plugin-registration.spec.ts` is a reader change with no red case (no plugin nests a file); the proof is the same test count from `npm run test:scripts` before and after.
- `npm run test:scripts` and `npm run lint:docs` pass.
- After the push: the first CI run shows the three shard jobs and the MCP build, all green.

## 6. Risks

- **A shard that is red today turns the run red.** Checked first: all three shards were `success` on `50810f882` (run 48822484973).
- **A flaky mocked suite now blocks.** Unit suites are offline by rule; a flake is a defect to fix in that suite, not a reason for the flag.
- **The MCP build adds time to the `docker` job.** It shares the job's layer cache only partly (a different Dockerfile); the job's 60-minute limit leaves room (it took 2 min on run 48822484973).
