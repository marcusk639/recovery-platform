@AGENTS.md

## Claude Code only

- `session-check.sh` is wired as the SessionStart hook in `../.claude/settings.json`.
- `../.claude/agent-gates/guard.sh` (with `implementer.settings.json`) is a Claude Code hook for unattended `claude -p --settings` runs. It is fast feedback only; `verify-diff.sh` is the control.
