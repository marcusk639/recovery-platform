@AGENTS.md

## Claude Code only

These load only when a Claude session is started in `regroup/web`; a session started at the repo root or in `regroup/`
doesn't load them.

- Hooks in `.claude/settings.json`: `block-prod-env.sh` blocks edits to `src/environments/environment.prod.ts` (also a
  `permissions.deny` entry); `lint-on-edit.sh` runs TSLint on edited `.ts` files (non-blocking).
- Agent: `.claude/agents/security/security-reviewer.md`. MCP: the context7 server in `.mcp.json`.
- Web skills (`regroup-web-deploy`, `regroup-web-new-firestore-service`) live in the repo-root `.claude/skills/`.
- Details: `../docs/technical/web/claude-automations.md`.
