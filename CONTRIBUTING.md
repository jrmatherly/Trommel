# Contributing to Ever Jobs

Thanks for your interest in contributing to Ever Jobs! This guide covers adding new source packages, testing, and code conventions.

## Adding a job source

A source is a plugin package under `packages/plugins/<plugin-id>/`. The id starts with `source-`, `source-ats-` or `source-company-`.

- The contract, the package layout, the four registration lines and the crawl rules are in [`.claude/rules/plugins.md`](.claude/rules/plugins.md).
- The step-by-step procedure, with the scaffolders that write most of it, is in [`.claude/skills/new-source-plugin/SKILL.md`](.claude/skills/new-source-plugin/SKILL.md).
- Sources are discovered through `PluginRegistry`. Do not add a source to `jobs.module.ts` or `jobs.service.ts`.
- Do not add a sleep or a rate delay. Pacing and retries live in `HttpClient`. See [`docs/CRAWL_POLICY.md`](docs/CRAWL_POLICY.md).

## Running Tests

```bash
# The core suites CI gates on (common, plugin, models, analytics, api, mcp, cli)
npm test

# Every unit suite, about 1,960 plugin suites (CI shards these; slow locally)
npx jest

# Specific test file
npx jest packages/common/__tests__/helpers.spec.ts --no-coverage

# Verbose output
npx jest --verbose --no-coverage --testPathPatterns __tests__

# Live e2e specs: they call real job sites. Opt-in only.
EVER_JOBS_E2E=1 npx jest --testPathPatterns e2e-spec
```

`npm run test:fast` and `npm run test:e2e` match nothing and exit 1 without `EVER_JOBS_E2E=1`. CI sets it for the health smoke job (`test-fast`).

## Before you open a pull request

Run `npm run test:scripts` (registration, layout and rule checks), the plugin's tests with `npx jest --testPathPatterns 'packages/plugins/<plugin-id>/' --testPathIgnorePatterns e2e-spec`, and the type check from `CLAUDE.md`.

## Code style

File names are `kebab-case.ts`, classes `PascalCase`, methods `camelCase`. Import external packages first, then `@ever-jobs/*`, then relative paths. TypeScript only.
