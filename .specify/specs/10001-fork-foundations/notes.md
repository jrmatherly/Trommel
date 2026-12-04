# Notes: 10001 — Fork foundations

## Host baseline (Task 7)

Plans 2 to 4 compare their own runs against this table. A later plan fails its perf box when a check that passed here fails, or when a wall time grows by more than half on the same machine.

Each check ran once, by itself, as `/usr/bin/time -l mise exec node@26 -- <command>`, with `NODE_OPTIONS=--max-old-space-size=4096` where the row says 4 GB. Every number is one run. Wall time is `real` and includes the `mise exec` start. Peak memory is the maximum resident set size `time` reports, which is the largest single process in the tree, not the sum of Jest's workers.

| Check | Result | Wall time | Peak memory | Register |
| --- | --- | --- | --- | --- |
| Install (`npm ci`) | exit 0 | 19.30 s | 0.95 GB (footprint 1.75 GB) | 19 s, 1,076 packages |
| Type check, default heap | exit 0, 0 errors | 22.13 s | 1.69 GB | exit 134, 73 s |
| Type check, 4 GB heap | exit 0, 0 errors | 19.57 s | 1.95 GB | 0 errors, 42 s, about 2.5 GB |
| API build type check, 4 GB heap | exit 0, 0 errors | 8.80 s | 1.35 GB | not measured |
| Docs lint | pass | 1.44 s | 0.46 GB | pass, 3 s |
| Script tests | 22 suites, 339 tests pass | 6.51 s | 0.44 GB | 22 suites, 339 tests, 9 s |
| Core tests | 175 suites pass, 1 skipped; 6,390 tests pass, 4 skipped | 200.02 s | 2.06 GB | 175 suites pass, 1 skipped; 6,390 tests pass, 4 skipped; 231 s |
| Feature plugins | 19 suites pass; 592 tests pass, 85 skipped | 20.44 s | 0.76 GB | 17 suites; 495 pass, 5 skipped; 13 s |
| MCP tests | 7 suites, 135 tests pass | 4.35 s | 0.37 GB | 7 suites, 135 tests, 4 s |
| Hook scripts (`.claude/hooks/test-hooks.sh`) | exit 0, all hook checks pass | 29.55 s | 0.01 GB | not measured |

- Commit: `2d3275c6` on `develop`.
- Machine: `arm64`, `hw.memsize` 19,327,352,832 bytes (18 GB), 12 cores. The 1-minute load average was 6.57 when the runs began and 6.02 before the core tests, so the machine was not idle.
- `node -v`: v26.14.0. `npm -v`: 11.21.3.
- Date: 2026-12-03.
- Task 5: the Stop hook passes all four steps. Run by hand, `.claude/hooks/check-docs.sh` exits 2 in 2.2 s on a broken link and names the file, and exits 0 after the repair. A real turn end in a Claude Code session was blocked and the hook named `does-not-exist.md`. `.claude/hooks/test-hooks.sh` reports all checks pass.

Where the host differs from the register:

- **Type check, default heap.** Exit 0 here against exit 134 in the register. The section below gives the cause.
- **Type check, 4 GB heap.** 19.57 s against 42 s (22 s faster, about half) and 1.95 GB against about 2.5 GB. Different machine and Node patch release; no second run separates the two.
- **Docs lint.** 1.44 s against 3 s.
- **Script tests.** Same counts; 6.51 s against 9 s.
- **Core tests.** Same counts; 200.02 s against 231 s (31 s or 13% faster).
- **Feature plugins.** 19 suites against 17, 97 more passing tests and 80 more skipped, 20.44 s against 13 s (7.4 s or 57% slower). The command runs eight plugins and the register ran six. A second, untimed run of `store-postgres-prisma` and `store-sqlite-drizzle` alone gives 2 suites, 97 pass and 80 skipped, so the other six plugins give exactly the register's 17 suites, 495 pass and 5 skipped. The register's six are the eight minus those two stores. The wall times are not split, so how much of the 7.4 s the two extra suites cost is not measured.
- **MCP tests.** Same counts; 4.35 s against 4 s.
- **Install.** The package count was not recounted.

No run reached a real job site and no `*.e2e-spec.ts` ran. The one `ECONNREFUSED` in the core-test output is an error message a health-snapshot test makes up (`pg ECONNREFUSED`), not a connection attempt.

## Type check memory (Task 4)

The register measured exit 134 (heap out of memory) after 73 s at Node's default heap, in a container on Node 26.12.1. On this host (macOS, 18 GB, Node 26.14.0) the same check passes without the setting, because Node sizes its default heap from the machine's memory: `v8.getHeapStatistics().heap_size_limit` is 4192 MB here, about the 4096 the fix sets. The container the register used has 9 GB, and Node's default limit there is 2144 MB (`docker run --rm --entrypoint node ever-local-jobs-api -e ...`, measured 2026-12-03), below the 2.5 GB the check used there. A CI runner's memory is not measured: there is no `origin` to run one (true when written; `origin` was added later on 2026-12-03, and nothing has been pushed, so no CI run exists). The setting stays because it makes the heap the same on every machine.

2026-12-03, later: an `origin` now exists (`jrmatherly/Trommel`), but nothing has been pushed to it, so CI has still never run and the runner's memory is still not measured.

The three type-check rows in the baseline table come from Task 4's runs on 2026-12-03. The peak stays under the 3.5 GB line at which the next plan should raise the value.
