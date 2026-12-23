@AGENTS.md

## Claude Code only

- The repo-root `.claude/rules/regroup-*.md` files named in AGENTS.md load automatically by their `paths:` when you
  open matching files; read them yourself when you change code they cover without opening it.
- Repo-root skills: `regroup-run-functions`, `regroup-new-callable`, `regroup-deploy-fn`, `regroup-run-migration`,
  `regroup-stripe-scenarios`. Subagents: `regroup-functions-auditor`, `regroup-stripe-webhook-reviewer`.
- The firebase MCP server can't query regroup's project: use `docs/live-reads.md`.
