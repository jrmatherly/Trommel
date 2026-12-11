# AGENTS.md — Ever Jobs (Authoritative Rules for AI Agents)

> This file is the single source of truth for agents (Claude Code, OpenAI Codex, Cursor, etc.)
> working on the **Ever Jobs** monorepo. Cross-check every spec, doc, and code file you create
> or edit against the rules in this document.

---

## 0. North Star

Ever Jobs is a **modular, plugin-driven, TypeScript-only NestJS monorepo** for multi-source
job scraping & analysis. It must be:

1. **Modular** — plugins/adaptors for almost every feature (sources, ATS, AI, exports, UI).
2. **Replaceable** — every plugin can be enabled / disabled / swapped at runtime.
3. **Performant** — extreme runtime performance: streaming, pooling, caching, parallelism.
4. **Documented for AI** — `docs/` and `.specify/` answer every reasonable agent question.

---

## 1. Source-of-Truth Documents

| File / Folder                | Role                                                                |
| ---------------------------- | ------------------------------------------------------------------- |
| `AGENTS.md` (this file)      | Authoritative rules for all coding agents.                          |
| `CLAUDE.md`                  | Claude-specific operating notes (loads `AGENTS.md` by reference).   |
| `docs/`                      | All long-form specs, plans, ADRs, runbooks, glossaries.             |
| `docs/index.md`              | Full index of every doc — keep in sync.                             |
| `docs/log.md`                | Append-only changelog of doc/spec changes (newest at top).          |
| `docs/questions.md`          | Open questions; agents add options & a default; humans review.      |
| `.specify/`                  | GitHub Spec Kit directory: `memory/`, `specs/`, `templates/`.       |
| `tool_manifest.json`         | Machine-readable description of API endpoints & sources.            |
| `README.md`                  | User-facing overview; do not duplicate spec content here.           |

Path-scoped rules live in `.claude/rules/`. Claude Code loads them on its own; every other agent
opens the one for the area before editing there: `plugins.md` (`packages/plugins/`,
`packages/plugin/`, `site.enum.ts`), `performance.md` (`apps/`, `packages/`) and
`docs-and-specs.md` (`docs/`, `.specify/`). The Claude Code skills
`.claude/skills/new-source-plugin/SKILL.md` and `.claude/skills/upstream-review/SKILL.md` are plain
Markdown procedures that any agent can follow by hand. Keep your own credentials and private MCP
servers in your agent's user configuration, never in this repository.

---

## 2. Hard Rules (do not violate)

1. **TypeScript only.** No JavaScript runtime sources, no Python, no shell-pipeline logic
   beyond build/devops scripts. Tests, CLI commands, plugins → all `.ts`.
2. **Spec-Kit-first.** No coding without a written spec under `.specify/specs/`
   that includes: problem statement, scope, non-goals, contracts, test plan.
3. **Plugin-by-default.** New features = new package under `packages/plugin/` or
   `packages/plugins/<plugin-id>/`. The core (`apps/api`, `apps/cli`) only orchestrates.
4. **Replaceable contracts.** Every plugin implements an interface from `@ever-jobs/models`
   or `@ever-jobs/plugin`; no plugin imports another plugin directly.
5. **Current deps, deliberately.** Keep dependencies on current stable versions through
   Renovate, which waits 7 days after a release (`renovate.json` `minimumReleaseAge`). A bump
   outside it is its own decision, recorded in `docs/log.md`; lockfile and `overrides` changes
   follow their rows in `docs/upstream-review/deviations.md`.
6. **Reuse existing libs** when popular & well-maintained (Cheerio, Playwright, Axios,
   Cache Manager, BullMQ, Zod, etc.) — do not reinvent.
7. **Tests required.** Unit tests live next to plugin source (self-contained packages);
   e2e tests collocate under `apps/api/__tests__/e2e/` or `apps/<app>/__tests__/e2e/`.
8. **Performance.** Default to: streaming responses, async iterators, connection pools,
   bounded concurrency (`Promise.allSettled` with a limit), Redis cache, structured indexes.
   *Since Spec 1690:* load on any one host is bounded centrally by the crawl-policy
   per-host limiter in `@ever-jobs/common`; plugins declare site needs in
   `@SourcePlugin({ crawl })` instead of hand-rolling delays.
9. **Move, don't delete.** Move an outdated doc or spec to `docs/_archive/`
   and improve code in place; mark deprecated code with `@deprecated` and a removal target.
   Upstream tooling the fork does not use (a workflow, a bot config) is removed in its own
   commit with a row in `docs/upstream-review/deviations.md`.
10. **Security.** All HTTP I/O goes through `@ever-jobs/common` HTTP client (~~UA rotation~~,
    timeouts, retries, redacted logging). Never log secrets.
    *Amended 2026-09-25 (Spec 1690) — "UA rotation" is superseded by:* a **configurable
    honest identity** (by default a User-Agent naming Ever Jobs; a plugin sends its own
    UA only through a manifest opt-in with `userAgentReason`) and the **crawl policy**
    (per-host pacing, stable proxy per site, back-off that honours `Retry-After`,
    optional robots.txt, an egress guard against private destinations). The old
    browser identity (and the browser pool's rotating UAs) stays available as
    `EVER_JOBS_CRAWL_PRESET=legacy`.
    Operator guide: [`docs/CRAWL_POLICY.md`](docs/CRAWL_POLICY.md).
11. **Be exhaustive.** Don't summarize — write full specs, full task lists, full test plans.

---

## 3. Repository Layout (canonical)

The tree is in [`docs/REPO_LAYOUT.md`](docs/REPO_LAYOUT.md). Read it before adding a top-level
directory or a new kind of package.

---

## 4. Spec Kit Workflow (mandatory before code)

Every change follows the **Specify → Plan → Tasks → Implement** loop popularised by GitHub
Spec Kit. The four artefacts live in `.specify/specs/<NNN>-<slug>/`:

| File           | Author    | Purpose                                                    |
| -------------- | --------- | ---------------------------------------------------------- |
| `spec.md`      | agent     | Functional spec: what, why, scope, non-goals, contracts.   |
| `plan.md`      | agent     | Implementation plan: phases, packages touched, risks.      |
| `tasks.md`     | agent     | Ordered task list (each ≤ 1 day, with acceptance criteria).|
| `notes.md`     | optional  | Free-form research, links, dead-ends.                      |

There is no `docs/specs/` mirror. `.specify/specs/` is the only location.

**Rule:** if a feature lacks at least `spec.md` + `plan.md` + `tasks.md`, do not write code for it.

---

## 5. Plugin Contract (must implement)

The contract (`IScraper`, `IPluginMetadata`, `companyDomains`), the package layout and the
five-place registration (four wiring files and a market tag, Spec 10032) are in [`.claude/rules/plugins.md`](.claude/rules/plugins.md). Read it
before touching `packages/plugins/`, `packages/plugin/` or `site.enum.ts`. Claude Code loads it
on its own for those paths; other agents must open it.

---

## 6. Performance Mandates

Concurrency, timeouts, caching, retry, parsing and memory bounds are in
[`.claude/rules/performance.md`](.claude/rules/performance.md). Read it before changing code
under `apps/` or `packages/`. Since Spec 1690 pacing and retries live in `HttpClient`: never add
a sleep or a retry loop in a plugin.

---

## 7. Test Strategy

| Layer        | Location                                       | Tooling   |
| ------------ | ---------------------------------------------- | --------- |
| Unit         | `packages/<pkg>/__tests__/` *(self-contained)* | Jest      |
| Integration  | `apps/api/__tests__/integration/`              | Jest      |
| E2E          | `apps/api/__tests__/e2e/` (collocated)         | Jest+Supertest |
| Smoke        | `apps/api/__tests__/health.e2e-spec.ts`        | Jest      |
| Docs lint    | `npm run lint:docs`                            | `scripts/docs-lint.ts` |
| Type check   | `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit` | tsc |

CI (`.github/workflows/ci.yml`) runs the docs lint, the script tests, the type check, the builds
and the Jest suites. There is no lint step: ESLint and the `lint` script were removed (Spec 10062).

**Test scope.** Do not run the whole Jest suite locally (a bare `npx jest`, `npm run test:sources`):
about 1,950 plugins (some 1,840 suites), which CI runs in shards. `npm test` runs `test:core`, and
`jest.config.js` uses one worker only in CI and with `EVER_JOBS_E2E=1`, half the cores otherwise.
Locally run the type check, `npm run test:core`, `npm run test:scripts` and the suites of the
packages you touched. For a change that reaches every plugin (a lockfile update,
`@ever-jobs/common`), say that the plugin suites are left to CI. If a wide local run is needed, pass
`--maxWorkers=8` and a `--testPathPatterns` slice.

**Live requests.** `POST /api/jobs/search` with a valid body is a real search. Since Spec 10014 a
search that names no source is a 400, but a server running an older release, or one before 0.8.0
with `EVER_JOBS_EMPTY_SEARCH=allow` (removed in 0.8.0, Spec 10026), starts every source against
live job sites for it, and with auth off an empty body is valid there. Treat every server as the
older kind.

- To prove auth, routing or rate limiting without scraping, send a known field with a wrong value,
  such as `{"siteType":["not-a-site"]}`, which `@IsEnum` rejects with a 400 (after the auth and
  rate-limit guards, so a bad key still gets its 401). Never send an empty body or unknown keys: the
  global validation pipe drops unknown keys (`whitelist: true`, `forbidNonWhitelisted: false`), so
  `{"foo":1}` becomes `{}` and crawls every source.
- Send a real search only when the task is one plugin: name it in `siteType` and keep
  `resultsWanted` small. Say in the report that you sent it.

---

## 8. Commit & PR Conventions

- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`).
- Scope is the package or app: `feat(plugin/source-foo): add Foo scraper`.
- Each commit must leave the repo in a green-CI state.
- In the scheduled unattended run only, *commit and push* after every successful run
  ([`docs/runbooks/scheduled-run.md`](docs/runbooks/scheduled-run.md)). In an interactive session, commit or push when asked.
- Never `git push --force` to `develop` or `main`.

---

## 9. The "questions.md" Loop

In the scheduled unattended run, whenever you encounter an ambiguity:

1. Add it to `docs/questions.md` with **Options A/B/C**.
2. Pick the most defensible default and mark it **`(default — proceeding)`**.
3. Continue with the default; the human owner will revise later.

This keeps the schedule unblocked while preserving an audit trail.

In an interactive session, ask the person instead, and record the answer in `docs/questions.md`
when it settles a standing question.

---

## 10. Cross-Check Before Committing

Before opening a commit, verify:

- [ ] `AGENTS.md` rules satisfied (this file).
- [ ] Spec exists (`.specify/specs/<id>/spec.md`).
- [ ] `docs/index.md` updated.
- [ ] `docs/log.md` appended (newest entry at top).
- [ ] `docs/questions.md` reflects any new ambiguities.
- [ ] Tests added/updated and passing.
- [ ] No new `console.log` outside dev/scripts.
- [ ] No JavaScript or non-TS source added.
- [ ] Plugin registered in *all five* places (enum, index, tsconfig, jest, `SOURCE_MARKETS` tag).

---

## 11. Fork

This repository is a fork of `ever-co/ever-jobs`. It ports upstream changes one at a time and
never merges upstream.

- The fork point, the last reviewed upstream commit and every review's verdicts are under
  [`docs/upstream-review/`](docs/upstream-review/deviations.md).
- [`docs/upstream-review/deviations.md`](docs/upstream-review/deviations.md) lists where this
  fork differs on purpose. Check it before changing anything it names, and add a row when you
  introduce a new standing difference from upstream.
- A fix that starts in this fork gets a row in that table and no commit trailer. The
  `upstream-review` skill's section "A fix that starts here" has the rule.
- A commit that brings an upstream change in ends with `Ported from upstream <full sha>`.
- Never `git merge` or `git pull` from `upstream`, and never push to it. The fork's own remote is
  `origin` (`jrmatherly/Trommel`, public). `develop` was first pushed there on 2026-12-04; push only when the owner asks.
- Claude Code: run the `upstream-review` skill. Other agents: follow
  `.claude/skills/upstream-review/SKILL.md` by hand; the driver script it names is plain bash.

---

_Last revised: 2026-12-11 (§7: no lint step, Spec 10062). Earlier, 2026-12-10 (§7 plugin suite count). Earlier, 2026-12-08 (§5 and §10: five-place registration, Spec 10032; §7 "Live requests": `EVER_JOBS_EMPTY_SEARCH=allow` exists only before 0.8.0, Spec 10026). Earlier, 2026-12-06 (§1 names the path-scoped rules and skills for agents other than Claude Code; §7 gains the test-scope and live-request rules, moved from `CLAUDE.md`; plan 7 Phase D). Earlier, 2026-12-06 (§2.5 points at Renovate's release age, §2.8 drops `p-limit`, §2.9 says move instead of delete and how unused upstream tooling goes). Earlier, 2026-12-04 (§11 records the first push; §2 and §4 name `.specify/specs/` as the only spec location; §7 Smoke row points at `health.e2e-spec.ts`). Earlier, 2026-12-03 (fork: §11; §8 and §9 scoped to the scheduled run; §7 names the checks CI runs; §3, §5 and §6 moved to `docs/REPO_LAYOUT.md` and `.claude/rules/`; §7 type check sets a 4 GB heap)_
