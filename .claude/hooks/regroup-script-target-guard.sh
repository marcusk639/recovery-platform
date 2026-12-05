#!/usr/bin/env bash
#
# PreToolUse (Bash): refuse Regroup data scripts that would write to PRODUCTION.
#
# Scripts that import regroup/functions/src/scripts/scriptBootstrap.ts target
# phoenix-cleanhouse unless REGROUP_SCRIPT_TARGET=regroup-e2e or
# FIRESTORE_EMULATOR_HOST is set (scriptTarget.ts). legacy:cancel and migrate:run
# don't use the bootstrap and act on production whatever is set. A production
# write is for a person to run (`! <command>` at the prompt), not an agent.
# Dry runs and read-only scripts (report:*, stripe:verify-live) pass.
#
# Exit 2 blocks the tool call and shows stderr to the model.
set -euo pipefail

cmd=$(jq -r '.tool_input.command // empty')
[ -n "$cmd" ] || exit 0

# npm|pnpm|yarn [flags] run[-script] [flags] <script>
runner='(npm|pnpm|yarn)([[:space:]][^;&|]*)?[[:space:]]run(-script)?[[:space:]]([^;&|]*[[:space:]])?'
end='([[:space:];&|"'"'"']|$)'
always='(legacy:cancel|migrate:run)'
targeted='(migrate:[a-z0-9-]+:(apply|run)|backfill:[a-z0-9-]+:apply|rent:reverse:apply|switch:set|roles:promote-manager|demo:mark-account)'
direct='(node|ts-node|tsx)[[:space:]][^;&|]*scripts/[A-Za-z0-9_]+\.(js|ts)([[:space:]][^;&|]*)?[[:space:]]--apply'

refuse() {
  echo "regroup-script-target-guard: $1" >&2
  echo "Production writes from Regroup scripts are for the user to run themselves (\`! <command>\`)." >&2
  echo "For staging prefix REGROUP_SCRIPT_TARGET=regroup-e2e (with GOOGLE_APPLICATION_CREDENTIALS=\$HOME/.config/regroup-e2e/service-account.json); for the emulator set FIRESTORE_EMULATOR_HOST." >&2
  exit 2
}

if grep -Eq "${runner}${always}${end}" <<<"$cmd"; then
  refuse "this script acts on production regardless of REGROUP_SCRIPT_TARGET."
fi

if grep -Eq "${runner}${targeted}${end}" <<<"$cmd" || grep -Eq "$direct" <<<"$cmd"; then
  if grep -Eq "REGROUP_SCRIPT_TARGET=[\"']?regroup-e2e[\"']?${end}" <<<"$cmd" ||
    grep -Eq 'FIRESTORE_EMULATOR_HOST=[^[:space:];&|]+' <<<"$cmd" ||
    [ "${REGROUP_SCRIPT_TARGET:-}" = "regroup-e2e" ] || [ -n "${FIRESTORE_EMULATOR_HOST:-}" ]; then
    exit 0
  fi
  refuse "this writes to phoenix-cleanhouse (production): no REGROUP_SCRIPT_TARGET=regroup-e2e or FIRESTORE_EMULATOR_HOST."
fi

exit 0
