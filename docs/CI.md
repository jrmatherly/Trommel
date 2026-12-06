# Continuous Integration — blocking and non-blocking jobs

The `CI` workflow (`.github/workflows/ci.yml`) runs on every push and pull
request to `main` and `develop` (plus a weekly schedule and manual dispatch).
This page says which jobs can turn a run red and which only report.
In this fork the two live jobs run only when the repository variable
`EVER_JOBS_LIVE_E2E` is `1`; otherwise they show as skipped.

In this fork every action in the workflow is GitHub's own and is pinned to a
full commit SHA, with the release in a trailing comment (`# v7.0.1`). No step
calls an action from another repository. `scripts/__tests__/ci-workflow.spec.ts`
fails on a tag pin, on an action from any other owner, and on a live line (one
that is not only a comment) that names upstream's organisation or its package
registry.

Pull requests and branch pushes run in-cluster: the `ci-builds` runner executes
the unchanged workflow with `act` and reports one
commit status, `ci-builds/ci.yml`. It is red when any job fails. act does **not**
read a job-level `continue-on-error`; only the step-level one makes a failure
non-blocking there. The job-level flag still applies on GitHub-hosted runners
(fork pull requests).

## Blocking jobs (a failure fails the run)

These are deterministic: they run offline against code, mocks and fixtures, so a
failure means the change is wrong.

| Job                             | What it checks                                                             |
| ------------------------------- | -------------------------------------------------------------------------- |
| Docs Lint                       | `npm run lint:docs` and the `scripts/` unit tests                          |
| Build & Type-Check              | API and spec type-check, `nest build` for the API and the CLI              |
| Test (Health & Smoke)           | the `apps/api` health endpoint specs                                       |
| Test (Core)                     | `npm run test:core`: common, plugin, models, analytics, API, MCP, CLI unit |
| Test (Feature Plugins)          | dedup, merge, stores, liveness, legitimacy and career-level plugins        |
| Docker Build                    | image build and a `/health` check of the started container                 |
| Test (Source Scrapers unit N/3) | the mocked source-plugin suites; see the note below                        |
| Fork history                    | HEAD meets upstream's branch only at the fork point; see the note below    |

Fork history is the one job that reaches the network: `.github/scripts/fork-history.sh`
fetches upstream's branch read-only (URL and branch from
`docs/upstream-review/watermark.json`) and fails when a merge base lies past `forkPointSha`,
which means upstream commits were merged in. It blocks on that, not on the fetch: when upstream
cannot be fetched it warns and passes. A malformed watermark fails before any fetch: a
`forkPointSha` that is not the full SHA of a commit in HEAD's history, or an `upstreamBranch` that is not a plain
branch name (a refspec such as `+a:refs/heads/b` would write a local ref). History that shares no
commit with upstream passes with a notice, since there is no merge to find. Two failures do not
pass as an outage: a branch upstream does not have (`git ls-remote` exit 2) and a
`git merge-base` error. The script is shared
with Assay byte for byte; change both together. `scripts/__tests__/fork-history.spec.ts` runs it
against throwaway repositories.

## Non-blocking test steps (`continue-on-error: true` on the step)

| Job                            | Why its test steps do not block                             |
| ------------------------------ | ----------------------------------------------------------- |
| Test (E2E - Live APIs)         | sends real requests to live services                        |
| Test (Source Scrapers e2e N/6) | the `*.e2e-spec.ts` suites call live third-party job boards |

In this fork both jobs run only when the repository variable `EVER_JOBS_LIVE_E2E`
is `1`, and each sets `EVER_JOBS_E2E: '1'` at job level, without which Jest
matches no `*.e2e-spec.ts` file. Both jobs carry `continue-on-error: true` on the job (read by GitHub-hosted
runners) and on each test step (read by act). Their setup steps (checkout,
`npm ci`) are not covered, so a failed install still fails the run.

### Why live-site jobs are not blocking

A live e2e suite depends on a site we do not control. On any given run some
board may be down, answer 429 or 403 to a shared CI address, or change its
listing markup or ranking. That says nothing about the pull request, and with
roughly 250 live suites a red run became the normal state, which hides real
failures.

So the live shards:

- keep running, and their results stay visible in the job logs (and, on
  GitHub-hosted runners, in the annotations from `--reporters=github-actions`);
- use `strategy.fail-fast: false`, so on GitHub-hosted runners one board's
  failure never cancels the sibling shards (act never cancels sibling legs);
- mark the test step `continue-on-error: true`, so a failing shard does not
  fail the run.

A failing live shard is a signal to fix the affected source (or its test), not a
reason to block unrelated work. The coverage a source needs in order to be
trusted lives in its fixture-based parser unit tests; assert exact behaviour
(URL building, parsing, mapping) there and keep the live test to shape checks
that do not depend on what a board ranks first.

### Note on the unit scraper shards

`Test (Source Scrapers unit N/3)` runs only mocked suites
(`--testPathIgnorePatterns e2e-spec`), so it is deterministic. Its
`continue-on-error: true` is on the job only, so it blocks the in-cluster run
and does not block a GitHub-hosted run.

## Releasing the two images (this fork)

`.github/workflows/release-image.yml` builds and pushes the API image and the
MCP image when a tag of the form `v<major>.<minor>.<patch>` is pushed. It is
separate from the `CI` workflow and runs no tests of its own. Its gate asks
GitHub whether `ci.yml` passed on the tagged commit, and publishes nothing when
it did not.

It replaces upstream's `docker-build-publish.yml`, which pushed to upstream's
registry path. Upstream's `deploy-do-prod.yml`, which deployed to upstream's
cluster, is removed too and has no counterpart here: deployment is outside this
repository. `ci.yml` and `release-image.yml` are the fork's only workflows, and
`scripts/__tests__/release-workflow.spec.ts` fails when the directory holds any
other file.

**To cut a release:**

1. For any release after the first, bump the version in all its places (the
   first release is `v0.1.0`, the version they already held): `version` in
   `package.json` and `apps/mcp/package.json`, the root, `""` and `apps/mcp`
   entries of `package-lock.json`, `.setVersion('…')` in
   `apps/api/src/openapi.ts`, `SERVER_VERSION` in `apps/mcp/src/index.ts`, and
   the `npm_package_version` fallback in `apps/api/src/health/health.controller.ts`.
   `scripts/__tests__/release-workflow.spec.ts` fails when they differ. Commit,
   push, and wait for CI to finish green.
2. Tag the commit that was pushed last with an annotated tag and push it:
   `git tag -a v0.1.0 -m "v0.1.0"`, then `git push origin v0.1.0`. Every release
   tag so far is annotated (`git cat-file -t v0.2.0` prints `tag`). CI runs on the last commit of a push, so an earlier
   commit of the same push has no run and is refused.

**What the run does.** `.github/scripts/check-release.sh` is the gate. It stops
the run unless all four hold:

- the ref is a tag (a branch can carry a version-like name, so the ref's type is
  checked as well as its name);
- its name is exactly `v<major>.<minor>.<patch>`;
- that version is the one in `package.json`;
- `ci.yml` has a successful run for the tagged commit, started by a push. The
  run's own conclusion is what counts, because some CI jobs are allowed to fail.
  A pull request run or a manual run of CI does not count.

The tag filter is a glob, and a manual run can start from any ref, so neither is
trusted. A tag pushed before CI is green fails at the gate: wait for CI, then
re-run the release from the Actions page. Do not delete and re-push the tag.
If CI failed on the tagged commit, fix it in a new commit and release that as
the next patch version.
The exception is a test that passes when re-run (a timing bound on a busy
runner): re-run the failed jobs of that same run with
`gh run rerun <run-id> --failed`. The re-run keeps the run's push event, so the
gate accepts it (run 47474397668, `v0.1.0`).
The run then pushes, for `linux/amd64`:

| Image | Built from | Tags |
| --- | --- | --- |
| `ghcr.io/<owner>/<repository>-api` | `Dockerfile`, target `runtime` | the version, and the commit SHA |
| `ghcr.io/<owner>/<repository>-mcp` | `.deploy/mcp/Dockerfile`, target `runtime` | the version, and the commit SHA |

The names come from the repository's own name, lower-cased. No `latest` tag is
pushed. Each image carries BuildKit provenance, an SBOM, and the
`org.opencontainers.image.source`, `.revision` and `.version` labels.

**Where the digests are.** The run's summary page prints one
`name:version@digest` line per image. A deployment pins that whole reference.

**When a run fails part-way.** The API image is pushed first. If the MCP build
then fails, re-run the workflow: a re-run pushes the same tag names again, and
a deployment that pins by digest is not affected. A release that must not be
reused is replaced by the next patch version, not by moving its tag. Two tag
rulesets on `v[0-9]*` (an owner setting, spec 10005 §6) let only the owner
create a release tag and stop anyone from moving or deleting one.

A first publish creates each package as private. Make both public in the
package settings if the cluster pulls without a secret.
