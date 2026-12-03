# Notes: 10001 — Fork foundations

Baseline: filled in by Task 7.

## Type check memory (Task 4)

The register measured exit 134 (heap out of memory) after 73 s at Node's default heap, in a container on Node 26.12.1. On this host (macOS, 18 GB, Node 26.14.0) the same check passes without the setting, because Node sizes its default heap from the machine's memory: `v8.getHeapStatistics().heap_size_limit` is 4192 MB here, about the 4096 the fix sets. The container the register used has 9 GB, and Node's default limit there is 2144 MB (`docker run --rm --entrypoint node ever-local-jobs-api -e ...`, measured 2026-12-03), below the 2.5 GB the check used there. A CI runner's memory is not measured: there is no `origin` to run one. The setting stays because it makes the heap the same on every machine.

Measured with `/usr/bin/time -l mise exec node@26 -- npx tsc ... --noEmit` on 2026-12-03:

| Command | `NODE_OPTIONS` | Exit | Wall time | Maximum resident set size |
| --- | --- | --- | --- | --- |
| `--project tsconfig.typecheck.json` | unset | 0 | 22.13 s | 1,689,550,848 bytes (1.69 GB) |
| `--project tsconfig.typecheck.json` | `--max-old-space-size=4096` | 0 | 19.57 s | 1,954,578,432 bytes (1.95 GB) |
| `--project apps/api/tsconfig.build.json` | `--max-old-space-size=4096` | 0 | 8.80 s | 1,350,795,264 bytes (1.35 GB) |

The peak stays under the 3.5 GB line at which the next plan should raise the value.
