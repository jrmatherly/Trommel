---
name: new-source-plugin
description: Add a job source plugin to ever-jobs (a job board, an ATS adapter, or a company careers page) using the repo's own probe, scaffold and wiring scripts. Use whenever the task is to add, scaffold or register a source, support a new company or ATS board, or fix a plugin that is "not showing up" in search, even if the user does not say "plugin".
---

# New source plugin

A source plugin is a package under `packages/plugins/source-*` plus four registration lines and a market tag (`SOURCE_MARKETS` in `packages/plugin/src/config/source-markets.ts`, Spec 10032: the countries the board serves, `GLOBAL`, or a request-country resolver; `wire-company-source-tail.ts` writes `GLOBAL` for a company plugin, add it by hand otherwise). The repo already has generators for the common cases. Use them: about 1,950 plugins follow their output, and a hand-written one drifts.

## 1. Pick the kind

| The source is | Package name | How to build it |
| --- | --- | --- |
| A company whose careers page is a board on an ATS we already support (Greenhouse, Lever, Ashby, Workable, Recruitee, SmartRecruiters, Workday and others) | `source-company-<slug>` | The scaffolder for that ATS. The plugin delegates to the ATS adapter. |
| A new ATS product | `source-ats-<name>` | By hand, copying the closest existing `source-ats-*`. |
| A job board or aggregator | `source-<name>` | By hand, copying the closest existing board plugin. |

Check first that it does not exist: `ls packages/plugins | grep -i <name>` and `grep -i <name> packages/models/src/enums/site.enum.ts`.

## 2. Spec first

`AGENTS.md` requires `spec.md`, `plan.md` and `tasks.md` under `.specify/specs/<NNN>-<slug>/` before code. A batch of delegating company plugins shares one batch spec.

The number comes from `npm run --silent spec:next`, which prints the next free number in the fork's band, 10000 to 19999 (`.claude/rules/docs-and-specs.md`). A plugin ported from upstream keeps upstream's spec and number.

## 3. Generate

Every script has its usage at the top of the file. Read that header before running one, because the input shape differs per script.

```bash
TS="npx ts-node --project tsconfig.base.json -r tsconfig-paths/register"

# Probe a board to confirm it answers and capture listings for the fixture
$TS scripts/probe-company-source.ts ...            # Greenhouse
$TS scripts/probe-ats-delegate-company-source.ts ...  # other ATS back ends

# Scaffold the package (and, for the Greenhouse scaffolder, the per-plugin spec)
$TS scripts/scaffold-company-source.ts <batch.json>
$TS scripts/scaffold-ats-delegate-company-source.ts scripts/seeds/ats-delegate-companies.json scripts/seeds/ats-delegate-company-verification.json [key,...]
# also: scaffold-ashby-, scaffold-lever-, scaffold-recruitee-, scaffold-smartrecruiters-, scaffold-workable-company-source.ts
```

The scaffolders only create files. They never touch the four shared files.

## 4. Register

```bash
$TS scripts/wire-company-source-tail.ts <seeds.json> [key,...]
```

This script is for company plugins. It appends the `Site` member, the `index.ts` import and module entry, the `tsconfig.base.json` alias, the `jest.config.js` mapping and a `GLOBAL` market tag at the tail of each block, skips what is already there, and fails before writing if an enum key or value is taken. For a hand-built plugin, add the same four lines at the tail of each block and a market tag by hand.

If the `Site` token is not what the company's domain derives to, add `companyDomains` to `@SourcePlugin` (`.claude/rules/plugins.md`, Contract).

## 5. Verify

```bash
npm run test:scripts                                    # plugin-registration.spec.ts must pass
npx jest --testPathPatterns 'packages/plugins/<plugin-id>/' --testPathIgnorePatterns e2e-spec
NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit
```

Then prove it against the running API, not only the unit test: start the API and `POST /api/jobs/search` with `{"siteType":["<site token>"],"resultsWanted":3}`. A response with jobs, or a diagnostic that names the real reason, is the evidence.

## 6. Docs

Add the spec row to `docs/index.md` and an entry at the top of `docs/log.md`. Run `npm run lint:docs`.

## What a hand-written plugin must get right

The rules load from `.claude/rules/plugins.md` when you edit a plugin. The three that the generators already handle and hand-written code tends to miss:

- Return `new JobResponseDto(jobs, classifyScrapeError(err))` from a `catch`, so a failed request is not reported as an empty board.
- No sleeps or retry loops. Declare pacing in `@SourcePlugin({ crawl })`.
- The failure test asserts the diagnostic reason, not just an empty list.
