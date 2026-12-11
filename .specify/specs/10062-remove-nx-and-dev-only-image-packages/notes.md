# Notes: 10062 — Remove nx, ESLint and `@types/uuid`; keep the Prisma CLI out of the API image

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10062 |
| Last updated | 2026-12-11 |

## Red (T1), at `d0dfae454`

`npx jest scripts/__tests__/build-tooling.spec.ts`:

```text
● build tooling (Spec 10062) › has no nx
    Expected: false
    Received: true
● build tooling (Spec 10062) › builds with nest
    Expected: "nest build && nest build cli"
    Received: "npx nx run-many --target=build --all"
● build tooling (Spec 10062) › carries no unused dev packages
    Received: "^10.8.0"
● build tooling (Spec 10062) › prunes dev-optional packages from the runtime image
    Expected pattern: /npm prune --omit=dev --omit=optional --workspaces=false/
Tests:       4 failed, 4 total
```

## Lockfile (T2)

`npm ls` before the change: nx 19.8.14 is the only parent of `@yarnpkg/parsers@3.0.0-rc.46` and `front-matter@4.0.2`. After `npm install --package-lock-only`, 103 lockfile entries are removed, none is added and no version moved (a script compared every `packages` key and version). `npm run build` wrote `dist/apps/api/main.js` and `dist/apps/cli/main.js`; `prisma-versions.spec.ts` passes.

## Image (T4)

`trommel-api:before` is the working tree at `d0dfae454`; `trommel-api:p2` adds the change. Both built locally (Docker 29.8.2).

| Check | Result |
| --- | --- |
| Size | 924 MB before, 698 MB after |
| `node_modules/prisma`, `effect`, `deepmerge-ts` in `p2` | absent |
| `new (require('@prisma/client').PrismaClient)()` in `p2` | constructs |
| Default store boot, `/health` | 200, `"version":"0.13.2"`; the only ERROR line is the `API_KEYS is empty` notice, the same in `before` |
| `EVER_JOBS_STORE=postgres`, `DATABASE_URL=postgresql://x@127.0.0.1:1/x` | `StoreConfigError: Postgres store unreachable … Can't reach database server`, not `Cannot find module` |
| Package folders in `before` and not in `p2` | 31, every one `devOptional` in the lockfile: `@prisma/config`, `@prisma/debug`, `@prisma/engines`, `@prisma/engines-version`, `@prisma/fetch-engine`, `@prisma/get-platform`, `@standard-schema/spec`, `@types/better-sqlite3`, `c12`, `citty`, `confbox`, `consola`, `deepmerge-ts`, `defu`, `destr`, `effect`, `empathic`, `exsolve`, `fast-check`, `giget`, `jiti`, `node-fetch-native`, `nypm`, `ohash`, `pathe`, `perfect-debounce`, `pkg-types`, `prisma`, `rc9`, `tinyexec`, `typescript`. The other differences are empty scope folders the old prune left behind |

Home-cluster checked at 19:00 UTC 2026-12-11: nothing there runs the Prisma CLI or `store:postgres:migrate` in trommel-api; the namespace has only the trommel-api and trommel-mcp Deployments with default entrypoints, and `EVER_JOBS_STORE` is unset.
