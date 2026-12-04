#!/usr/bin/env bash
#
# Tests for .claude/hooks/regroup-script-target-guard.sh and regroup-ratchet-guard.sh.
# Run: bash .claude/hooks/tests/regroup-guards.test.sh
set -uo pipefail

HOOKS="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pass=0
fail=0

# expect <want-exit> <hook> <tool> <field> <value> <label>
expect() {
  local want=$1 hook=$2 tool=$3 field=$4 value=$5 label=$6 got
  jq -n --arg t "$tool" --arg f "$field" --arg v "$value" '{tool_name:$t, tool_input:{($f):$v}}' |
    env -u REGROUP_SCRIPT_TARGET -u FIRESTORE_EMULATOR_HOST bash "$HOOKS/$hook" >/dev/null 2>&1
  got=$?
  if [ "$got" -eq "$want" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    echo "FAIL ($label): want exit $want, got $got — $value"
  fi
}

S=regroup-script-target-guard.sh
expect 2 $S Bash command 'cd regroup/functions && npm run rent:reverse:apply -- --house h1' 'prod apply'
expect 2 $S Bash command 'npm --prefix regroup/functions run switch:set -- payments on' 'prefix + switch:set'
expect 2 $S Bash command 'npm run -s backfill:house-listings:apply' 'flag before script'
expect 2 $S Bash command 'npm run migrate:house-sub:run' 'migrate :run'
expect 2 $S Bash command 'npm run demo:mark-account -- --uid abc' 'demo mark'
expect 2 $S Bash command 'node lib/scripts/reverseRentCharges.js --apply' 'direct node --apply'
expect 2 $S Bash command 'REGROUP_SCRIPT_TARGET=regroup-e2e npm run legacy:cancel' 'legacy:cancel ignores target'
expect 2 $S Bash command 'npm run migrate:run' 'migrate:run always prod'
expect 2 $S Bash command 'REGROUP_SCRIPT_TARGET=prod npm run rent:reverse:apply' 'wrong target value'
expect 0 $S Bash command 'REGROUP_SCRIPT_TARGET=regroup-e2e GOOGLE_APPLICATION_CREDENTIALS=$HOME/x.json npm run backfill:house-listings:apply' 'staging'
expect 0 $S Bash command 'FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run rent:reverse:apply' 'emulator'
expect 0 $S Bash command 'npm run backfill:house-listings:dry-run' 'dry run'
expect 0 $S Bash command 'npm run migrate:house-sub:dry-run' 'migrate dry run'
expect 0 $S Bash command 'npm run migrate:dry-run' 'migrate:dry-run'
expect 0 $S Bash command 'npm run stripe:verify-live -- --project phoenix-cleanhouse' 'read-only script'
expect 0 $S Bash command "grep -n 'rent:reverse:apply' regroup/functions/package.json" 'grep for the name'
expect 0 $S Bash command 'npm test' 'unrelated'
expect 0 $S Edit file_path '/x/regroup/functions/package.json' 'not Bash'

R=regroup-ratchet-guard.sh
expect 2 $R Edit file_path '/repo/regroup/mobile/.typecheck-baseline' 'edit baseline'
expect 2 $R Write file_path '/repo/regroup/mobile/.typecheck-baseline' 'write baseline'
expect 2 $R Bash command 'cd regroup/mobile && npm run typecheck:ratchet -- --update' 'npm --update'
expect 2 $R Bash command 'node scripts/typecheck-ratchet.js --update' 'node --update'
expect 2 $R Bash command 'echo "x" >> regroup/mobile/.typecheck-baseline' 'append redirect'
expect 2 $R Bash command 'sed -i "" "1d" regroup/mobile/.typecheck-baseline' 'sed -i'
expect 0 $R Bash command 'cd regroup/mobile && npm run typecheck:ratchet' 'check only'
expect 0 $R Bash command 'wc -l regroup/mobile/.typecheck-baseline 2>/dev/null' 'read with 2>'
expect 0 $R Bash command 'git diff -- regroup/mobile/.typecheck-baseline' 'git diff'
expect 0 $R Edit file_path '/repo/regroup/mobile/src/App.tsx' 'other file'

echo "regroup guards: ${pass} passed, ${fail} failed"
[ "$fail" -eq 0 ]
