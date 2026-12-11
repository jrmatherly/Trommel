# Notes: 10061 — CI: block on the plugin unit suites and build the MCP image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10061 |
| Last updated | 2026-12-11 |

## Shards before the change (T1)

CI run 48822484973 on `50810f882` (the newest finished `develop` push run when P1 started; run 48844158096 on `2bccb632b` later finished with the same three green shards): `Test (Source Scrapers unit 1/3)`, `2/3` and `3/3` all `success`, about 11 minutes each. Every job's runner label was `ubuntu-latest`. The commit has no commit status (0 contexts); the only check-run app is `github-actions`, so no in-cluster `ci-builds` run exists.

## Red (T2), the final test body against `ci.yml` at `2bccb632b`

`npx jest scripts/__tests__/ci-workflow.spec.ts` with only `ci.yml` reverted to `HEAD`:

```text
● ci.yml Test (Source Scrapers unit) and Docker jobs (Spec 10061) › blocks on a failing unit shard
    Expected substring: not "continue-on-error"
    Received string:        "    name: Test (Source Scrapers unit ${{ matrix.shard }}/3)
● ci.yml Test (Source Scrapers unit) and Docker jobs (Spec 10061) › builds the MCP image from the file and target the release builds
    Expected substring: "docker build -f .deploy/mcp/Dockerfile --target runtime "
    Received string:    "    name: Docker Build
Tests:       2 failed, 41 passed, 43 total
```

An earlier form of the MCP case matched a regex; review replaced it with one that reads the file and target from `release-image.yml`, so the two workflows cannot drift. A mutation check (`--target runtimeX` in `ci.yml`) also turns it red.

## Test count (T4)

`npm run test:scripts` before any change: 35 suites, 500 tests. The recursive read adds no test; after the change the count is 502, the two new `ci-workflow.spec.ts` cases.
