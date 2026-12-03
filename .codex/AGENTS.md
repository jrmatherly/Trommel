# ECC for Codex CLI

This supplements the root `AGENTS.md` with a repo-local ECC baseline.

## Repo Skill

- Repo-generated Codex skill: `.agents/skills/ever-jobs/SKILL.md`
- Codex does not load `.claude/rules/`. Open the rule file for the area before you edit there:
  `.claude/rules/plugins.md` (`packages/plugins/`, `packages/plugin/`, `site.enum.ts`),
  `.claude/rules/performance.md` (`apps/`, `packages/`) and `.claude/rules/docs-and-specs.md`
  (`docs/`, `.specify/`).
- The Claude Code skills `.claude/skills/new-source-plugin/SKILL.md` and
  `.claude/skills/upstream-review/SKILL.md` are plain Markdown procedures. Follow them by hand.
- Keep user-specific credentials and private MCPs in `~/.codex/config.toml`, not in this repo.

## MCP Baseline

Treat `.codex/config.toml` as the default ECC-safe baseline for work in this repository.
The generated baseline enables GitHub, Context7, Exa, Memory, Playwright, and Sequential Thinking.

## Multi-Agent Support

- Explorer: read-only evidence gathering
- Reviewer: correctness, security, and regression review
- Docs researcher: API and release-note verification

## Workflow Files

- No dedicated workflow command files were generated for this repo.

Use these workflow files as reusable task scaffolds when the detected repository workflows recur.