---
name: ever-jobs
description: Conventions for the ever-jobs monorepo (a NestJS job-scraping API built from source plugins). Use before writing or reviewing any code, test, doc or spec in this repository.
---

# ever-jobs conventions

`AGENTS.md` at the repo root is the rule set. This skill only says where each rule lives, so it
cannot drift from them.

| Before you touch | Read |
| --- | --- |
| Anything | `AGENTS.md` §2 (hard rules), §4 (spec before code), §10 (checklist before a commit) |
| `packages/plugins/`, `packages/plugin/`, `packages/models/src/enums/site.enum.ts` | `.claude/rules/plugins.md` |
| `apps/`, `packages/` | `.claude/rules/performance.md` |
| `docs/`, `.specify/` | `.claude/rules/docs-and-specs.md` |
| A new source plugin | `.claude/skills/new-source-plugin/SKILL.md` |
| Anything that came from upstream | `AGENTS.md` §11 and `docs/upstream-review/deviations.md` |

## House style

- TypeScript only under `apps/`, `packages/` and `scripts/`. `__tests__/fixtures/` is the one place a `.js` file may live.
- File names are `kebab-case.ts`, classes `PascalCase`, methods `camelCase`.
- Import order: external packages, then `@ever-jobs/*` aliases, then relative paths. A plugin never imports another plugin.
- `async`/`await`, not `.then`.
- Commits follow Conventional Commits with the package or app as scope: `fix(plugin/source-foo): ...`.

## Checks

```bash
NODE_OPTIONS=--max-old-space-size=4096 npx tsc --project tsconfig.typecheck.json --noEmit
npm run test:scripts
npx jest --testPathPatterns 'packages/plugins/<id>/' --testPathIgnorePatterns e2e-spec
npm run lint:docs
```

`npm run lint` has no ESLint config behind it. `*.e2e-spec.ts` files make live requests.

## Fork

This repository is a fork. The `upstream` remote is read-only for us: port its commits one at a
time, never merge it, and commit only when asked.
