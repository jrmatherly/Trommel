# Tasks: 10001 — Fork foundations

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10001 |
| Last updated | 2026-12-03 |

- [ ] T0 Band and `repo` value confirmed. Check: the register's "Owner decisions" item 6 names 10000 to 19999 and `jrmatherly/ever-jobs`.
- [ ] T1 Install on the host. Check: `ls node_modules/.bin/ts-node node_modules/.bin/jest node_modules/.bin/tsc` prints three paths and `git status` is unchanged.
- [ ] T2 Band row and this spec. Check: `npm run lint:docs` exits 0, and `SPEC_FORK_REPO=jrmatherly/ever-jobs npm run --silent spec:next` prints `10002`.
- [ ] T3 Node pinned. Check: `node -v` in the repo prints `v26.14.0` without `mise exec`.
- [ ] T4 Type check with a 4 GB heap. Check: the type check exits 0 with `NODE_OPTIONS=--max-old-space-size=4096`.
- [ ] T5 Stop hook blocks a failing lint. Check: `.claude/hooks/check-docs.sh` exits 2 on a broken link, 0 after the fix.
- [ ] T6 Fork-only fix recorded. Check: the `upstream-review` skill has "A fix that starts here" and `AGENTS.md` §11 points at it.
- [ ] T7 Baseline. Check: `notes.md` holds one row per check with result, wall time and peak memory.
