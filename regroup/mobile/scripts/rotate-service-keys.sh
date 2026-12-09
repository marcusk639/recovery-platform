#!/usr/bin/env bash
# Rotates GCP service account keys. Requires gcloud CLI authenticated as an Owner.
# Usage: ./scripts/rotate-service-keys.sh <service-account-email> <leaked-key-id>
#
# Run once per leaked key. Example:
#   ./scripts/rotate-service-keys.sh firebase-adminsdk-abc@phoenix-cleanhouse.iam.gserviceaccount.com abc123def456
#
# Creates the replacement first, so the account is never left without a key,
# then deletes the leaked key. The leaked key is deleted even if the create
# fails: a leaked key must not stay live because its replacement couldn't be made.

set -euo pipefail

SA_EMAIL="${1:?Usage: $0 <service-account-email> <leaked-key-id>}"
LEAKED_KEY_ID="${2:?Usage: $0 <service-account-email> <leaked-key-id>}"
OUTPUT_DIR="${HOME}/.secrets"
umask 077
mkdir -p "$OUTPUT_DIR"

echo "=== Rotating key for: $SA_EMAIL ==="

NEW_KEY_FILE="${OUTPUT_DIR}/${SA_EMAIL%%@*}-$(date +%Y%m%d-%H%M%S).json"
created=0
if gcloud iam service-accounts keys create "$NEW_KEY_FILE" --iam-account="$SA_EMAIL"; then
  created=1
  chmod 600 "$NEW_KEY_FILE"
  echo "    New key saved to: $NEW_KEY_FILE"
  echo "    Store this securely. Do NOT commit it to git."
else
  echo "    ✗ Creating the new key failed. Deleting the leaked key anyway." >&2
fi

echo "    Deleting leaked key ID: $LEAKED_KEY_ID"
gcloud iam service-accounts keys delete "$LEAKED_KEY_ID" \
  --iam-account="$SA_EMAIL" \
  --quiet
echo "    Leaked key deleted."

if [ "$created" -ne 1 ]; then
  echo "=== Leaked key revoked, but there is NO replacement key: create one before anything needs it. ===" >&2
  exit 1
fi
echo "=== Done ==="
