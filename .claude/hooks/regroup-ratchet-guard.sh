#!/usr/bin/env bash
#
# PreToolUse (Edit|Write|MultiEdit|NotebookEdit|Bash): keep
# regroup/mobile/.typecheck-baseline a ratchet.
#
# The baseline pins known type errors so CI fails only on new ones
# (regroup/mobile/scripts/typecheck-ratchet.js). Editing it, or regenerating it
# with --update (which writes whatever errors exist now, new ones included), is
# how a new type error would get waved through. Fix the error instead. When
# errors have been FIXED, the user regenerates the baseline after checking the
# diff only removes lines.
#
# Exit 2 blocks the tool call and shows stderr to the model.
set -euo pipefail

input=$(cat)
tool=$(jq -r '.tool_name // empty' <<<"$input")

refuse() {
  echo "regroup-ratchet-guard: $1" >&2
  echo "regroup/mobile/.typecheck-baseline only shrinks. Fix the new type error rather than pinning it." >&2
  echo "If errors were fixed, ask the user to run \`! cd regroup/mobile && npm run typecheck:ratchet -- --update\` and check the diff only removes lines." >&2
  exit 2
}

case "$tool" in
  Bash)
    cmd=$(jq -r '.tool_input.command // empty' <<<"$input")
    if grep -Eq '(typecheck-ratchet(\.js)?|typecheck:ratchet)[^;&|]*--update' <<<"$cmd"; then
      refuse "regenerating the baseline is the user's call."
    fi
    if grep -Eq '(^|[^0-9&>])>{1,2}[[:space:]]*[^[:space:];&|]*typecheck-baseline' <<<"$cmd" ||
      grep -Eq '(^|[[:space:];&|])(tee|cp|mv|rm|truncate|sed[[:space:]]+-i|perl[[:space:]]+-[a-zA-Z]*i)[^;&|]*typecheck-baseline' <<<"$cmd"; then
      refuse "this command writes the baseline."
    fi
    ;;
  Edit | Write | MultiEdit | NotebookEdit)
    path=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")
    case "$path" in
      *regroup/mobile/.typecheck-baseline) refuse "edits to the baseline are blocked." ;;
    esac
    ;;
esac

exit 0
