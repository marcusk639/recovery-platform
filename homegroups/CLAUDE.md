@AGENTS.md

## Claude Code only

These apply when the session starts in `homegroups/` (they use `CLAUDE_PROJECT_DIR`):

- **Hooks** (`.claude/settings.json`): block Edit/Write to `.env*` and lock files; run Prettier on edited `.ts/.tsx/.js/.jsx/.json/.css/.scss/.md` under `mobile/` or `functions/` (in `functions/` that applies the root single-quote config, so run `npx eslint --fix` on the file afterwards); run `tsc --noEmit` after edits under `functions/src/`.
- **MCP** (`.mcp.json`): `detox` (detox-mcp, for `mobile/`), `firebase`, `context7`.
- **Skills:** `/iterative-review` and `/business-strategy` (`.claude/skills/`). Repo-root skills: `/homegroups-run-emulators`, `/homegroups-run-functions`, `/homegroups-run-mobile`, `/homegroups-run-web`, `/homegroups-test-rules`, `/homegroups-deploy-functions`, `/homegroups-new-callable`, `/homegroups-e2e-run`.
- **Subagents** (`.claude/agents/`): `code-quality/cloud-function-reviewer`, `code-quality/redux-slice-reviewer`, `security/firestore-rules-reviewer`, `security/stripe-reviewer`.
