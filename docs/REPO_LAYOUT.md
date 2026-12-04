# Repository layout

The canonical tree. `AGENTS.md` §3 points here.

```
ever-jobs/
├── AGENTS.md                # this file
├── CLAUDE.md                # Claude operating notes
├── README.md
├── package.json             # npm workspaces (apps/* + packages/*)
├── tsconfig.base.json       # path aliases for every package
├── nx.json                  # nx task graph
├── .specify/                # GitHub Spec Kit
│   ├── memory/              #   constitution, principles
│   ├── specs/               #   per-feature specs (ID-prefixed)
│   └── templates/           #   spec/plan/tasks templates
├── docs/
│   ├── index.md             # auto-maintained doc index
│   ├── log.md               # append-only changelog of doc edits
│   ├── questions.md         # open questions for the human owner
│   ├── adr/                 # architectural decision records
│   ├── plans/               # implementation plans (one per feature)
│   ├── runbooks/            # operational guides
│   └── *.md                 # legacy / reference docs (keep, never delete)
├── apps/
│   ├── api/                 # NestJS HTTP/GraphQL/MCP server
│   ├── cli/                 # nest-commander based CLI
│   ├── mcp/                 # standalone MCP server (AI-agent integration)
│   └── web/                 # (future) frontend dashboard plugin host
├── packages/
│   ├── plugin/              # core plugin infra (registry, decorator, discovery)
│   ├── plugins/             # all source/feature plugins (1 dir per plugin)
│   │   ├── source-*/        # search-source plugins
│   │   ├── source-ats-*/    # ATS plugins
│   │   ├── source-company-*# company-page plugins
│   │   ├── dedup-*/         # deduplication engines
│   │   ├── merge-*/         # merge strategies
│   │   ├── store-*/         # persistence (memory, SQLite via Drizzle, Postgres via Prisma)
│   │   ├── liveness-*/      # job liveness checks
│   │   ├── legitimacy-*/    # job legitimacy checks
│   │   ├── career-level-*/  # career-level classifiers
│   │   ├── ai-*/            # AI/LLM enrichment plugins (future)
│   │   └── ui-*/            # frontend-feature plugins (future)
│   ├── common/              # shared HTTP client + utils
│   ├── models/              # DTOs (class-validator), enums, interfaces
│   └── analytics/           # job-data analytics core
└── scripts/                 # build/devops scripts (TS or Bash; never required at runtime)
```
