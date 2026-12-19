#!/usr/bin/env bash
#
# Runs the payment suite: server tests against its own emulators (offset ports, so
# manual-testing emulators can stay up) and the regroup-local Stripe sandbox.
#
#   npm run test:payments              everything
#   npm run test:payments -- harness   files matching "harness"
#
# Never prints a secret value. See regroup/mobile/maestro/README.md.
set -euo pipefail

E2E_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REGROUP_DIR="$(cd "${E2E_DIR}/.." && pwd)"
FUNCTIONS_DIR="${REGROUP_DIR}/functions"

refuse() {
  echo "payment suite: $1" >&2
  exit 1
}

command -v lsof >/dev/null || refuse "lsof is needed to check the emulator ports are free"
for port in 5101 8180 9160 9399 9599 4410 4510 9310 9510 8185; do
  if lsof -iTCP:"${port}" -sTCP:LISTEN -n -P >/dev/null 2>&1; then
    refuse "port ${port} is in use; another payment suite run may still be going"
  fi
done

# The Stripe key and webhook secrets in functions/.secret.local, which the emulator charges
# with, are checked by stripe-local-setup.ts below (assertEmulatorSecrets), and again by
# every Stripe suite (assertSafeTarget), so running Jest directly can't skip the check.

cd "${E2E_DIR}"
# Setup is idempotent. It writes the suite's own .env.demo-regroup-payments, never the
# manual emulators' .env.demo-regroup-e2e.
npx ts-node scripts/stripe-local-setup.ts
npx ts-node scripts/stripe-local-setup.ts --sweep-clocks

(cd "${FUNCTIONS_DIR}" && npm run -s build)

# The functions emulator spawns its workers with this shell's environment under
# .secret.local's values, so a Stripe or SendGrid secret exported here would reach the
# functions unchecked (and all of them would, if firebase-tools refused the file). Unset
# every secret the functions declare; assertSafeTarget refuses a run that still has one.
SECRET_NAMES="$(npx ts-node -T -e 'console.log(require("./src/payments/harness/guards").functionSecretNames().join(" "))')"
[ -n "${SECRET_NAMES}" ] || refuse "could not list the functions' secrets"
for name in ${SECRET_NAMES}; do
  unset "${name}"
done

# The emulator's firebase-admin wrapper drops admin.firestore.FieldValue; see the file.
export NODE_OPTIONS="--require ${E2E_DIR}/emulator/preserve-admin-statics.js ${NODE_OPTIONS:-}"

# Quoted per argument, so a -t filter with spaces reaches Jest as one argument.
JEST_ARGS="$(printf '%q ' "$@")"
cd "${REGROUP_DIR}"
# Pub/Sub only so the functions emulator loads the scheduled functions; the rent rows
# call the hourly job over HTTP (harness/rentJob.ts). Storage because account deletion
# lists and deletes the user's files (SUB-038): without it the Admin SDK in the
# functions emulator calls real Cloud Storage, which has no bucket for this project.
exec firebase emulators:exec --project demo-regroup-payments --config firebase.payments.json \
  --only auth,firestore,functions,pubsub,storage \
  "cd e2e && npx jest --config jest.payments.config.js ${JEST_ARGS}"
