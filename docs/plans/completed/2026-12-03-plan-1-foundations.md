# Fork Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. The owner chose subagent-driven execution on 2026-12-03. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Note, 2026-12-03, after this plan ran.** The owner named the fork Trommel and added `origin` (`jrmatherly/Trommel`). The band row's `repo` is now `jrmatherly/Trommel`, and `npm run --silent spec:next` works with no `SPEC_FORK_REPO`. The steps below that set the variable or say there is no `origin` are the history of the run. Nothing has been pushed, so CI has still never run.

**Goal:** Give the fork what every later plan needs before code can change: a spec-number band, a working Node 26 toolchain on the host, a type check that fits in memory, a live docs hook, a stated way to record a fork-only fix, and a measured baseline.

**Architecture:** Configuration and documents only. Nothing under `apps/` or `packages/` changes. Two upstream-owned files gain lines (`.specify/ranges.json`, `.github/workflows/ci.yml`), four lines in total, and each gets a row in the deviations table.

**Tech Stack:** Node 26.14.0 through mise, npm workspaces, ts-node, Jest, `scripts/docs-lint.ts`, the `upstream-review` skill.

**Spec:** `.specify/specs/10001-fork-foundations/spec.md` (Task 2 creates it). Evidence is in the [findings register](../2026-12-03-audit-findings.md): FND-1, FND-2, FND-3, FND-5.

## What changes, and in what order

| Task | Result | Depends on | Tracked files it may touch |
| --- | --- | --- | --- |
| 0 | The band and its `repo` value, confirmed 2026-12-03 | none | none |
| 1 | `node_modules` exists on the host, built with Node 26.14.0 | none | none (`node_modules/` is git-ignored) |
| 2 | Band row, spec folder 10001, `npm run spec:next` works | 0, 1 | `.specify/ranges.json`, `.specify/specs/10001-fork-foundations/*`, `.claude/rules/docs-and-specs.md`, `.claude/skills/upstream-review/SKILL.md`, `docs/upstream-review/deviations.md`, `docs/index.md`, `docs/log.md` |
| 3 | Node pinned for the repo, install documented | 2 | `.node-version`, `CLAUDE.md`, `docs/upstream-review/deviations.md`, `docs/log.md` |
| 4 | The type check runs with a 4 GB heap everywhere it is named | 2 | `.github/workflows/ci.yml`, `CLAUDE.md`, `AGENTS.md`, three `SKILL.md` files, `docs/upstream-review/deviations.md`, `docs/log.md` |
| 5 | The Stop hook is shown to block a failing docs lint | 3 | none |
| 6 | "A fix that starts here" is written down | 2 | `.claude/skills/upstream-review/SKILL.md`, `AGENTS.md`, `docs/log.md` |
| 7 | Baseline table in the spec's `notes.md` | 3, 4, 5 | `.specify/specs/10001-fork-foundations/notes.md`, `docs/log.md` |

Tasks 3, 4 and 6 are independent of each other once Task 2 has landed. Plans 2 to 4 wait for Tasks 2, 3, 4 and 6. Nothing here changes an interaction a user sees, so no task is review-gated beyond the plan's approval.

Commits happen only after the owner approves this plan, one per task that changes tracked files (2, 3, 4, 6, 7), directly on `develop`.

## Global Constraints

- Every command after Task 1 runs as `mise exec node@26 -- <command>` from the repo root. On this machine `node@26` resolves to 26.14.0 (`mise ls node`).
- The type check is `NODE_OPTIONS=--max-old-space-size=4096 mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit`.
- Never run a `*.e2e-spec.ts`. Never send a request to a real job site.
- `npm run lint:docs` passes at every commit. Every new file under `docs/` or `.specify/` has a row in `docs/index.md`. Each commit that changes `docs/` or `.specify/` adds a `###` section under the `## 2026-12-03 — Fork: agent configuration and upstream tracking` header in `docs/log.md`, or under a new dated header at the top when the work runs on a later day.
- A task that changes an upstream-owned file ends by adding its row to `docs/upstream-review/deviations.md`. The "Since" cell is the day the commit is made.
- Commit messages are Conventional Commits. A fork-fix commit carries no trailer. `Ported from upstream <sha>` is for ports only.
- A hook blocks any shell command whose text names sending to, combining with or fetching from the read-only remote, even inside a quoted message. Write such a message to a file and use `git commit -F`.
- No `.js`, `.cjs`, `.mjs`, `.jsx` or `.py` file under `apps/`, `packages/` or `scripts/`. This plan adds no source file at all.

## Review Focus

Conditions the spec implies that no automated test covers. Each has a step that checks it once.

1. **A machine where mise ignores `.node-version`.** mise reads it only when `idiomatic_version_file_enable_tools` includes `node`. A person expects `node -v` in the repo to print 26.14.0. Task 3 step 2 checks it, and `CLAUDE.md` names the setting.
2. **`npm run spec:next` with no `SPEC_FORK_REPO` and no `origin`.** It exits 1 with "Could not determine the origin repo". A person expects the rule file to say so. Task 2 step 7 runs it both ways.
3. **An `origin` created under a different owner or name than the band row.** `spec:next` then fails with "No reserved range". The fix is to edit the row's `repo`. Task 2's deviations row says so.
4. **An install inside the image.** The image sets `NODE_ENV=production`, so `npm ci` there omits ts-node and Jest, and every check fails to start. Task 3 documents it. Task 3 step 2 checks `node_modules/.bin/ts-node` on the host.
5. **The Stop hook passing in silence.** It exits 0 when `jq` or `node_modules/.bin/ts-node` is missing. Task 5 step 1 checks both before trusting a pass.

---

### Task 0: Decisions, confirmed 2026-12-03

The owner deferred to the recommendation on both values, so nothing here waits. The register records it under "Owner decisions", item 6.

- **The band is `10000` to `19999`.** It overlaps neither existing row. Upstream uses 1 to 1761 of its 4999, so a clash needs upstream to hand out a new band above 9999.
- **The row's identity is `fork` `jrmatherly`, `repo` `jrmatherly/ever-jobs`.** `scripts/next-spec-number.ts` matches the row against `git remote get-url origin`, and against `SPEC_FORK_REPO` while there is no `origin`. `jrmatherly` is the owner's GitHub login (`gh api user --jq .login`), and the owner's other fork on this machine is `jrmatherly/llm-router`. If the future `origin` gets a different name, change `repo` in the one row and the `SPEC_FORK_REPO` value in `.claude/rules/docs-and-specs.md` in the same commit that adds the remote.

---

### Task 1: Install dependencies on the host (FND-2)

**Files:** none tracked. Creates `node_modules/` (git-ignored, about 700 MB).

**Interfaces:**
- Produces: `node_modules/.bin/ts-node`, `node_modules/.bin/jest`, `node_modules/.bin/tsc`, used by every later command.

- [ ] **Step 1: Confirm the runtime.** Run `mise exec node@26 -- node -v`. Expected: `v26.14.0`. If it prints an older 26.x, run `mise install node@26.14.0` and repeat.
- [ ] **Step 2: Install.** Run `mise exec node@26 -- npm ci` with `NODE_ENV` unset (`echo "${NODE_ENV:-unset}"` prints `unset`). Expected: exit 0 and about 1,076 packages. The register measured 19 s and 696 MB.
- [ ] **Step 3: Confirm the dev tools arrived.** Run `ls node_modules/.bin/ts-node node_modules/.bin/jest node_modules/.bin/tsc && git status --porcelain`. Expected: three paths, and `git status` shows only what it showed before the install.

- **Unit:** n/a, no code. **Live:** step 3. **Perf:** n/a. Install time is recorded in Task 7.

---

### Task 2: The spec band and spec 10001 (FND-1)

**Files:**
- Create: `.specify/specs/10001-fork-foundations/spec.md`, `plan.md`, `tasks.md`, `notes.md`
- Modify: `.specify/ranges.json` (2 upstream lines: a comma on line 5, one new line)
- Modify: `.claude/rules/docs-and-specs.md` (the `npm run spec:next` bullet)
- Modify: `.claude/skills/upstream-review/SKILL.md` (the "Spec numbers" bullet)
- Modify: `docs/upstream-review/deviations.md`, `docs/index.md`, `docs/log.md`

**Interfaces:**
- Produces: the band. Plans 2 to 4 create `.specify/specs/10002-security-correctness/`, `10003-dependencies-container/` and `10004-docs-rule-checks/`. The command that mints a number is `SPEC_FORK_REPO=jrmatherly/ever-jobs mise exec node@26 -- npm run --silent spec:next`.

How the code selects the row, read from `scripts/next-spec-number.ts` and `scripts/spec-ranges.ts` and run against this tree with the row added in memory:

- `resolveForkRepo` returns `SPEC_FORK_REPO` lowercased when it is set. Otherwise it runs `git remote get-url origin`, which fails here, and the script exits 1 with "Could not determine the origin repo".
- `findRangeForRepo` compares the row's `repo` case-insensitively. `fork` is a label used only in messages.
- The row has no `policy`, so the number is the highest in the band plus 1, or `start` when the band is empty. With the row and no fork spec the script prints `10000`. Once folder 10001 exists it prints `10002`. Number 10000 stays unused, which costs nothing.
- Upstream's own row names `ever-jobs/ever-jobs`, and upstream's repository is `ever-co/ever-jobs`. A lookup for `ever-co/ever-jobs` finds no row. That is upstream's to fix and this plan leaves it.
- `scripts/docs-lint.ts` check 6 fails any spec folder whose number is in no band. It reads neither `origin` nor `SPEC_FORK_REPO`. Check 7 fails a duplicate number.

- [ ] **Step 1: Write the failing test (the spec folder, before the band exists)**

Create the four files. `spec.md` and `plan.md` each need an H1 followed within 40 lines by a table.

`spec.md` opens:

```markdown
# Spec 10001 — Fork foundations

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10001 |
| Status       | in progress |
| Area         | Fork tooling |
| Last updated | <day of the commit> |
```

then these sections, each a few lines drawn from this plan: `## 1. Problem` (FND-1, FND-2, FND-3, FND-5 in one sentence each), `## 2. Scope` (the eight results in the table above), `## 3. Non-goals` (the "Not in this plan" list), `## 4. Contracts` (the band row, `.node-version` content, the type-check command, the four points of Task 6), `## 5. Test plan` (the verification step of each task).

`plan.md` is the same table without `Status` and `Area`, under `# Plan: 10001 — Fork foundations`, then one line: the plan is `docs/plans/2026-12-03-plan-1-foundations.md` (as a relative Markdown link, `../../../docs/plans/2026-12-03-plan-1-foundations.md`).

`tasks.md` is `# Tasks: 10001 — Fork foundations`, the table, and one checkbox line per task of this plan (T0 to T7) with its acceptance check.

`notes.md` is `# Notes: 10001 — Fork foundations` and the line "Baseline: filled in by Task 7."

- [ ] **Step 2: Add the index row so only the band check can fail**

Append to the table in `docs/index.md` §7, after the `5175` row:

```markdown
| 10001 | [Fork foundations](../.specify/specs/10001-fork-foundations/spec.md) - [plan](../.specify/specs/10001-fork-foundations/plan.md) - [tasks](../.specify/specs/10001-fork-foundations/tasks.md) - [notes](../.specify/specs/10001-fork-foundations/notes.md) | Fork-only. Spec band 10000 to 19999, Node 26.14.0 on the host, a 4 GB heap for the type check, how a fork-only fix is recorded, and the measured baseline. |
```

- [ ] **Step 3: Run the lint and see it fail.** Run `mise exec node@26 -- npm run lint:docs`. Expected: exit 1 with `✗ 1 spec(s) outside every reserved range:` and `10001-fork-foundations (number 10001 is outside every reserved band)`. Broken links to plans 2 to 4 from `docs/index.md` and the register may also be listed until those files exist. They are not this task's failure.

- [ ] **Step 4: Add the row to `.specify/ranges.json`**

Add a comma after the `makedeeply` row and append:

```json
    { "fork": "jrmatherly", "repo": "jrmatherly/ever-jobs", "start": 10000, "end": 19999 }
```

- [ ] **Step 5: Replace the blocked-spec text**

In `.claude/rules/docs-and-specs.md`, replace the bullet that starts "`npm run spec:next` does not work in this clone yet" with:

```markdown
- This fork's spec numbers are 10000 to 19999 (`.specify/ranges.json`, row `jrmatherly`). `npm run spec:next` prints the next one. It finds the row from the `origin` remote, and there is none yet, so run it as `SPEC_FORK_REPO=jrmatherly/ever-jobs npm run --silent spec:next`. Without the variable it exits 1 with "Could not determine the origin repo".
```

In `.claude/skills/upstream-review/SKILL.md`, replace the second sentence of the "Spec numbers" bullet with: "A spec written here takes its number from the fork's band, 10000 to 19999 (`.claude/rules/docs-and-specs.md`)."

- [ ] **Step 6: Record the deviation**

In `docs/upstream-review/deviations.md`, delete the "Which spec-number band does the fork use?" row from "Undecided" and add this row to the main table:

```markdown
| `.specify/ranges.json` has two rows: upstream, 1 to 4999, and MakeDeeply, 5001 to 5999 | A third row, `jrmatherly` for `jrmatherly/ever-jobs`, 10000 to 19999. Specs written here are numbered from it. Until an `origin` remote exists, `SPEC_FORK_REPO=jrmatherly/ever-jobs` selects it | <day of the commit> | ADAPT. Keep our row last on any port that touches the file. If the `origin` gets a different name, change the row's `repo`. If upstream reserves a band that overlaps ours, `npm run lint:docs` fails on the port: stop and ask the owner. | `.specify/ranges.json`, `.specify/specs/10001-fork-foundations/spec.md` |
```

Add a `### Spec band 10000 to 19999 and Spec 10001` section to `docs/log.md` naming the row, the new folder and the two replaced lines.

- [ ] **Step 7: Run the checks and see them pass**

| Run (each after `mise exec node@26 --`) | Expected |
| --- | --- |
| `npm run lint:docs` | No "outside every reserved range" and no "overlapping fork range" line. Exit 0 once plans 2 to 4 exist. |
| `npm run --silent spec:next` with `SPEC_FORK_REPO=jrmatherly/ever-jobs` set | `10002` |
| `npm run --silent spec:next; echo "exit $?"` with the variable unset | `next-spec-number: Could not determine the origin repo. Set SPEC_FORK_REPO=owner/repo to override.` and `exit 1` |
| `npx jest --testPathPatterns scripts/__tests__/spec-ranges` | PASS. The suite uses its own fixture bands, so it proves the allocator. The two rows above prove our row. |

- [ ] **Step 8: Commit**

```bash
git add .specify/ranges.json .specify/specs/10001-fork-foundations .claude/rules/docs-and-specs.md .claude/skills/upstream-review/SKILL.md docs/upstream-review/deviations.md docs/index.md docs/log.md
git commit -m "chore(specify): reserve spec band 10000-19999 for the fork and open spec 10001"
```

If `docs/plans/` is still untracked, add it in this commit too, since `docs/index.md` links it.

- **Unit:** the `spec-ranges` suite. **Live:** step 3 fails and step 7 passes on the real tree. **Perf:** n/a, one JSON row. `lint:docs` wall time is recorded in Task 7 against the register's 3 s.

---

### Task 3: Pin Node for the repo and document the install (FND-2)

**Files:**
- Create: `.node-version`
- Modify: `CLAUDE.md` (the Checks section)
- Modify: `docs/upstream-review/deviations.md`, `docs/log.md`

**Interfaces:**
- Produces: inside the repo, `node`, `npm` and `npx` resolve to 26.14.0 through the mise shims with no `mise exec`. Task 5 relies on this for the hook.

Why `.node-version` and not `.nvmrc` or `mise.toml`:

| Option | mise on this machine | Needs `mise trust` | Other readers |
| --- | --- | --- | --- |
| `.node-version` | reads it (`mise settings get idiomatic_version_file_enable_tools` prints `["node", "python"]`; a scratch folder holding the file made `node -v` print `v26.14.0`) | no | `actions/setup-node` through `node-version-file`, fnm, nodenv |
| `.nvmrc` | reads it, same setting | no | the same, plus nvm, which this machine does not use |
| `mise.toml` | reads it with any settings | yes, once per clone | mise only |

Neither `Dockerfile` nor `ci.yml` reads any of the three. Both carry the literal `26.12.1`, and plan 3 moves them to 26.14.0. `.node-version` is one new file and zero upstream lines.

- [ ] **Step 1: Create `.node-version`** containing the single line `26.14.0`.
- [ ] **Step 2: Verify resolution without `mise exec`.** Run `node -v && command -v npm && ls node_modules/.bin/ts-node`. Expected: `v26.14.0`, a path under `mise/shims`, and the ts-node path. If `node -v` prints another version, the mise setting is off on this machine: run `mise settings add idiomatic_version_file_enable_tools node`.

- [ ] **Step 3: Rewrite the Checks section of `CLAUDE.md`**

Put this above the existing code block:

```markdown
Node is pinned in `.node-version` (26.14.0). mise reads that file when its `idiomatic_version_file_enable_tools` setting includes `node`. Install once on the host with `mise exec node@26 -- npm ci`, and prefix a command with `mise exec node@26 --` in any shell where `node -v` prints something else. Do not install inside the Docker image for development: it sets `NODE_ENV=production`, so `npm ci` there leaves out ts-node, Jest and every other dev dependency.
```

Task 4 changes the type-check line of the same block.

- [ ] **Step 4: Record the deviation and the log entry**

```markdown
| No Node version file. The version is a literal in `Dockerfile`, `.deploy/mcp/Dockerfile` and `ci.yml` | `.node-version` holds `26.14.0` for work on the host, and `CLAUDE.md` Checks documents `mise exec node@26 -- npm ci` | <day of the commit> | Fork-only file. When a port changes the Node version in a Dockerfile or in `ci.yml`, change `.node-version` in the same commit. | `.node-version`, `CLAUDE.md` Checks |
```

Add `### Node 26.14.0 pinned for host work` to `docs/log.md`.

- [ ] **Step 5: Run `mise exec node@26 -- npm run lint:docs` (no new failure) and commit**

```bash
git add .node-version CLAUDE.md docs/upstream-review/deviations.md docs/log.md
git commit -m "chore(repo): pin Node 26.14.0 for host work and document the install"
```

- **Unit:** n/a, a one-line version file. **Live:** step 2. **Perf:** n/a. Nothing runs differently except which Node runs it.

---

### Task 4: A type check that fits in memory (FND-3)

**Files:**
- Modify: `.github/workflows/ci.yml` (the `build` job, 2 lines added, 0 upstream lines changed)
- Modify: `CLAUDE.md:18`, `AGENTS.md:126` and its "Last revised" line
- Modify: `.claude/skills/upstream-review/SKILL.md:86`, `.claude/skills/new-source-plugin/SKILL.md:60`, `.agents/skills/ever-jobs/SKILL.md:31`
- Modify: `docs/upstream-review/deviations.md`, `docs/log.md`

No script under `.claude/hooks/` runs `tsc` (`grep -n tsc .claude/hooks/*.sh` prints nothing), so no hook changes.

**Interfaces:**
- Produces: the one type-check command every plan uses, as in Global Constraints.

- [ ] **Step 1: See the failure (the baseline).** Run `/usr/bin/time -l mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit; echo "exit $?"`. Expected: `FATAL ERROR: ... JavaScript heap out of memory` and `exit 134`. The register measured 73 s in a container on Node 26.12.1. If it passes on this host, record the wall time and the "maximum resident set size" line in `notes.md` and continue: CI runners have less memory than this machine.

- [ ] **Step 2: Set the heap for the whole `build` job in `ci.yml`**

Both `tsc` steps (`Type-check` and `Type-check sources and specs`) are in the `build` job. Add two lines after its `timeout-minutes: 45`:

```yaml
    env:
      NODE_OPTIONS: --max-old-space-size=4096
```

A job-level `env` covers both steps and `nest build` without editing a line upstream wrote, so an upstream patch to either step still applies.

- [ ] **Step 3: Change the five documents**

In each file listed above, the line `npx tsc --project tsconfig.typecheck.json --noEmit` becomes `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit`. In `CLAUDE.md` extend the trailing comment to `# typecheck everything; runs out of memory at Node's default heap`. In `AGENTS.md` add to the "Last revised" line: `§7 type check needs a 4 GB heap`.

- [ ] **Step 4: See it pass**

Run: `NODE_OPTIONS=--max-old-space-size=4096 /usr/bin/time -l mise exec node@26 -- npx tsc --project tsconfig.typecheck.json --noEmit; echo "exit $?"`
Expected: no output from `tsc` and `exit 0`. The register measured 42 s and about 2.5 GB. The same command with `--project apps/api/tsconfig.build.json` also exits 0.

Run: `grep -rn "npx tsc --project tsconfig.typecheck.json" AGENTS.md CLAUDE.md .claude .agents .github | grep -v max-old-space-size`
Expected: only `.github/workflows/ci.yml`, whose step now inherits the job's `env`.

- [ ] **Step 5: Record the deviation and the log entry**

```markdown
| The `build` job in `ci.yml` runs both `tsc` steps at Node's default heap, where `tsconfig.typecheck.json` runs out of memory (exit 134) | The job sets `NODE_OPTIONS: --max-old-space-size=4096`, and every document that names the type check carries the same setting | <day of the commit> | ALREADY-HAVE check, the better fix wins. If upstream sets a heap size or splits the type check, take theirs and drop our two lines. | `.github/workflows/ci.yml` `build` job, `.specify/specs/10001-fork-foundations/notes.md` |
```

Add `### Type check runs with a 4 GB heap` to `docs/log.md`.

- [ ] **Step 6: Lint and commit**

```bash
git add .github/workflows/ci.yml CLAUDE.md AGENTS.md .claude/skills/upstream-review/SKILL.md .claude/skills/new-source-plugin/SKILL.md .agents/skills/ever-jobs/SKILL.md docs/upstream-review/deviations.md docs/log.md
git commit -m "chore(ci): give the type check a 4 GB heap"
```

- **Unit:** n/a, an environment variable. **Live:** steps 1 and 4 on the real tree. The workflow itself cannot run until an `origin` exists. **Perf:** metric: exit code, wall time and peak resident memory of the type check, probed with `/usr/bin/time -l`. Baseline: exit 134 after 73 s at the default heap, and exit 0 in 42 s using about 2.5 GB with 4096 (register, container, Node 26.12.1). Failing number: a non-zero exit with the setting, or a peak above 3.5 GB, which leaves too little of the 4 GB for growth and means the next plan should raise the value.

---

### Task 5: Prove the Stop hook blocks a failing lint

**Files:** none tracked. One line is added to `notes.md` and removed again.

**Interfaces:**
- Consumes: Task 1 (`node_modules/.bin/ts-node`) and Task 3 (bare `npm` resolves to 26.14.0 in the repo).

`.claude/hooks/check-docs.sh` exits 0 at once when `node_modules/.bin/ts-node` is missing, so it has never run its lint in this clone. It calls `npm run --silent lint:docs` after `cd "$CLAUDE_PROJECT_DIR"`. With `.node-version` in the repo root the mise shim on `PATH` picks 26.14.0, so the script needs no `mise exec` and no line of it changes. It also needs no heap setting: it runs ts-node on one script, not `tsc` on the project.

- [ ] **Step 1: Check the two silent exits are closed.** Run `command -v jq && ls -l node_modules/.bin/ts-node && node -v && command -v npm`. Expected: a jq path, the ts-node link, `v26.14.0`, and an npm path under `mise/shims`.
- [ ] **Step 2: Break a doc and run the hook by hand.** Append the line `[broken](./does-not-exist.md)` to `.specify/specs/10001-fork-foundations/notes.md`. Run `printf '{}' | CLAUDE_PROJECT_DIR="$PWD" .claude/hooks/check-docs.sh; echo "exit $?"`. Expected: stderr starts with `npm run lint:docs fails after your change under docs/ or .specify/` and lists the broken link, then `exit 2`.
- [ ] **Step 3: End a turn with the doc still broken.** In a Claude Code session started in this repo, end the turn. Pass: the status line shows "Linting docs", the turn does not end, and the hook's stderr comes back as feedback naming `does-not-exist.md`.
- [ ] **Step 4: Repair and confirm the pass.** Remove the line and run the step 2 command again. Expected: `exit 0`. Then run `.claude/hooks/test-hooks.sh` and expect every case to pass.

- **Unit:** `.claude/hooks/test-hooks.sh`. **Live:** steps 2 and 3. **Perf:** metric: wall time of the hook on a changed tree. Probe: `time` around the step 2 command. Baseline: 3 s for `lint:docs` (register). Failing number: over 60 s, a third of the hook's 180 s timeout.

---

### Task 6: How a fork-only fix is recorded (FND-5)

**Files:**
- Modify: `.claude/skills/upstream-review/SKILL.md` (a new section before "Decision log template")
- Modify: `AGENTS.md` §11 (one sentence), `docs/log.md`

**Interfaces:**
- Produces: the convention plans 2 to 4 cite as "`upstream-review` skill, A fix that starts here".

The skill covers reviewing and porting upstream commits. It says nothing about a fix that begins in the fork. `--diverged` prints `git diff --stat` between the merge-base and `HEAD`, so it already lists every file a fork fix changed once the fix is committed, and `--stat` marks such a file `~` in a later review. Neither says why the file differs. The deviations row does.

- [ ] **Step 1: Add the section to the skill**

```markdown
## A fix that starts here

The fork fixes defects in upstream's code itself and does not propose them upstream. Such a fix is a standing deviation:

- **One row per fix in `docs/upstream-review/deviations.md`**, in the existing five columns. "Verdict for an upstream change" says what a reviewer does when upstream touches the same code, for example "ALREADY-HAVE check, the better fix wins" or "ADAPT, keep our value". "Recorded in" names the file, and the test where one exists.
- **No commit trailer.** `Ported from upstream <full sha>` is for ports only and never appears on a fork fix. Conventional Commits with the package or app as scope is enough.
- **No marker comment in the changed file.** `--stat` already marks a file the fork changed as `~`, and `--diverged` lists it. A marker is one more hunk for a later port to conflict on.
- **The row is a docs change**, so it gets a `docs/log.md` entry and `npm run lint:docs`.

Prefer the fix that touches the fewest upstream lines: a new file and one registration line, a default behind an environment variable, a fork-only test.
```

- [ ] **Step 2: Point at it from `AGENTS.md` §11**

Add one bullet after the `deviations.md` bullet: "A fix that starts in this fork gets a row in that table and no commit trailer. The `upstream-review` skill's section "A fix that starts here" has the rule."

- [ ] **Step 3: Log, lint and commit**

Add `### How a fork-only fix is recorded` to `docs/log.md`. Run `mise exec node@26 -- npm run lint:docs`, then:

```bash
git add .claude/skills/upstream-review/SKILL.md AGENTS.md docs/log.md
git commit -m "docs(fork): say how a fix that starts in the fork is recorded"
```

- **Unit:** n/a, prose. **Live:** `S=.claude/skills/upstream-review/scripts/upstream-review.sh; UPSTREAM_REVIEW_OFFLINE=1 $S --diverged` lists `.specify/ranges.json` and `.github/workflows/ci.yml` after Tasks 2 and 4, which shows the driver sees a fork fix with no marker. **Perf:** n/a.

**The first logged review.** No review log is written now. The watermark's `lastReviewedSha` is `6702b0bb`, the same commit the cached `upstream/develop` ref points at, so the window is empty and a log would be invented. When upstream next moves, the first `docs/upstream-review/reviews/<date>-review.md` follows the skill's template and also carries:

- in "Headline", that it is the fork's first review and how many commits and days the window spans;
- for every commit that touches a file named in a deviations row, the row cited in "Evidence" and a verdict consistent with the row's "Verdict for an upstream change" cell;
- in "Red flags", any upstream change to `.specify/ranges.json`, to the Node version, to the `tsc` steps in `ci.yml`, or to code a fork fix from plans 2 to 4 changed;
- a verdict on upstream pull request 161 if it has landed (owner decision 3 in the register).

---

### Task 7: The baseline, as this plan's verification harness

**Files:**
- Modify: `.specify/specs/10001-fork-foundations/notes.md`, `.specify/specs/10001-fork-foundations/tasks.md`, `docs/log.md`

**Interfaces:**
- Produces: the table plans 2 to 4 compare their own runs against.

- [ ] **Step 1: Run each check once on the host and time it**

Prefix each with `/usr/bin/time -l mise exec node@26 --` (and with `NODE_OPTIONS=--max-old-space-size=4096` for the type checks). Run them one at a time on an otherwise idle machine.

| Check | Command | Register (container, Node 26.12.1) |
| --- | --- | --- |
| Install | from Task 1 step 2 | 19 s, 1,076 packages |
| Type check, default heap | from Task 4 step 1 | exit 134, 73 s |
| Type check, 4 GB heap | `npx tsc --project tsconfig.typecheck.json --noEmit` | 0 errors, 42 s, about 2.5 GB |
| API build type check | `npx tsc --project apps/api/tsconfig.build.json --noEmit` | not measured |
| Docs lint | `npm run lint:docs` | pass, 3 s |
| Script tests | `npm run test:scripts` | 22 suites, 339 tests, 9 s |
| Core tests | `npm run test:core` | 175 suites pass, 1 skipped; 6,390 tests pass, 4 skipped; 231 s |
| Feature plugins | `npx jest --testPathPatterns 'packages/plugins/(career-level-classifier\|dedup-hybrid\|legitimacy-detector\|liveness-http\|merge-default\|store-memory\|store-postgres-prisma\|store-sqlite-drizzle)/' --testPathIgnorePatterns e2e-spec` (unescape the bars outside this table) | 17 suites; 495 pass, 5 skipped; 13 s |
| MCP tests | `npx jest --testPathPatterns 'apps/mcp/' --testPathIgnorePatterns e2e-spec` | 7 suites, 135 tests, 4 s |
| Hook scripts | `.claude/hooks/test-hooks.sh` | not measured |

- [ ] **Step 2: Write the table into `notes.md`**

Columns: `Check | Result | Wall time | Peak memory | Register`. One row per check above. Under it, one line each for the commit SHA, the machine (`uname -m`, `sysctl -n hw.memsize`), `node -v`, `npm -v`, the date, and the Task 5 result. State that each number is one run. Where a result differs from the register, say which and by how much, and give the cause if a second run shows one.

- [ ] **Step 3: Tick the boxes in `tasks.md`, set `Status` to `done` in `spec.md`, log, lint and commit**

```bash
git add .specify/specs/10001-fork-foundations docs/log.md
git commit -m "docs(specify): record the host baseline for spec 10001"
```

- **Unit:** n/a. **Live:** the runs are the live check. **Perf:** this task is the perf record. A later plan fails its perf box when a check that passed here fails, or when a wall time grows by more than half against this table on the same machine.

---

## Not in this plan

- FND-4, the Node bump in `Dockerfile`, `.deploy/mcp/Dockerfile` and the `node-version` values in `ci.yml` (26.12.1 today): plan 3. Until it lands, the host runs 26.14.0 and the images run 26.12.1.
- A test that fails when `.node-version` and the Dockerfile's Node tag disagree: plan 3 can add it when it makes them agree. Before that it would fail.
- `actions/setup-node` reading `node-version-file: .node-version`: it would change seven upstream lines for no gain while CI cannot run.
- Creating the `origin` remote. Once it exists, `SPEC_FORK_REPO` is no longer needed and the rule line loses its second half.
- The other four "Undecided" rows in `deviations.md`.
- `README.md:1351`, which type-checks with `tsconfig.base.json` (DOC-5): plan 4.

## Unproven

- The `repo` value `jrmatherly/ever-jobs` is confirmed as the name to use, and no `origin` exists yet to check it against (Task 0).
- The type check has not been run on this host. Both figures come from one container run on Node 26.12.1. Task 4 measures them.
- Whether `apps/api/tsconfig.build.json` also runs out of memory at the default heap. Task 7 records its result with the heap set. The job-level setting covers it either way.
- `spec:next` printing `10002` was shown by importing `scripts/spec-ranges.ts` into a scratch script with the row added in memory, not by `npm run spec:next`. Task 2 step 7 runs the real command.
- That a Claude Code session's hook environment has the mise shims on `PATH`. The shell used to write this plan does. Task 5 step 3 is the check. If it fails, the hook's `npm` line becomes `mise exec node@26 -- npm run --silent lint:docs`.
- The register says "six feature plugins". `packages/plugins/` holds eight directories that are not `source-*`. Task 7 runs all eight and the suite count will show which six the register ran.
- The CI change cannot run anywhere until an `origin` with Actions exists.
