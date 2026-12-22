#!/usr/bin/env bash
#
# Start the Homegroups emulator suite for e2e (project demo-homegroups-e2e,
# config homegroups/firebase.e2e.json) and seed it, then keep it running in the
# foreground for the mobile app to use. Ctrl-C stops the emulators.
#
#   cd homegroups/functions && npm run e2e:emulators
#
# Steps: port guard (aborts if any emulator port is taken; Homegroups, Regroup
# and detox-recovery share them), JDK 21 check, functions build, .secret.local
# (npm run emulator:secrets), emulators:start, wait for every port, seed.
# To reseed a running suite: npm run e2e:seed. Stripe webhooks: npm run
# stripe:listen in another terminal.
set -euo pipefail

FUNCTIONS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HOMEGROUPS_DIR="$(cd "${FUNCTIONS_DIR}/.." && pwd)"
PROJECT="demo-homegroups-e2e"

export GCLOUD_PROJECT="${PROJECT}"
export FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"
export FIREBASE_STORAGE_EMULATOR_HOST="127.0.0.1:9199"
# The functions emulator inherits this shell's env. utils/stripe.ts switches to
# the STRIPE_TEST_* names when STRIPE_TEST_SECRET_KEY is set, so drop them.
for name in $(env | sed -n 's/^\(STRIPE_TEST_[A-Z_]*\)=.*/\1/p'); do unset "${name}"; done

ensure_jdk21() {
  local cur
  cur="$(java -version 2>&1 | sed -n 's/.*version "\([0-9]*\).*/\1/p' | head -1)"
  [[ -n "${cur}" && "${cur}" -ge 21 ]] && return 0
  for prefix in /opt/homebrew /usr/local; do
    local home="${prefix}/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
    if [[ -x "${home}/bin/java" ]]; then
      export JAVA_HOME="${home}" PATH="${home}/bin:${PATH}"
      echo "▶ Using JDK 21 at ${JAVA_HOME}."
      return 0
    fi
  done
  echo "✗ firebase-tools needs JDK 21+ (brew install openjdk@21)." >&2
  return 1
}

wait_for_port() {
  for _ in $(seq 1 90); do
    nc -z 127.0.0.1 "$1" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

cd "${FUNCTIONS_DIR}"
node scripts/e2e/ports.js # exits 3 (and so this script) when a port is busy
ensure_jdk21

echo "▶ Building functions (the emulator loads functions/lib) ..."
npm run build
node scripts/e2e/write-emulator-secrets.js

echo "▶ Starting emulators (auth, firestore, storage, functions) for ${PROJECT} ..."
(cd "${HOMEGROUPS_DIR}" && exec firebase emulators:start --project "${PROJECT}" \
  --config firebase.e2e.json --only auth,firestore,storage,functions) &
EMU_PID=$!
trap 'echo; echo "▶ Stopping emulators ..."; kill "${EMU_PID}" 2>/dev/null || true; wait "${EMU_PID}" 2>/dev/null || true' INT TERM EXIT

for port in 4000 8080 9099 9199 5001; do
  if ! wait_for_port "${port}"; then
    echo "✗ Emulator port ${port} did not open within 90s." >&2
    exit 1
  fi
done
# The functions emulator opens :5001 before it has loaded the triggers. Give it
# a moment so the seed's member writes reach onMemberWrite (the seed sets the
# same claims itself either way).
sleep 5

node scripts/e2e/seed.js

echo
echo "✅ Homegroups emulators running and seeded (${PROJECT})."
echo "   Auth :9099 · Firestore :8080 · Storage :9199 · Functions :5001 · UI http://127.0.0.1:4000"
echo "   Accounts: homegroups/e2e/testAccounts.json · reseed: npm run e2e:seed"
echo "   Ctrl-C stops the emulators."
wait "${EMU_PID}"
