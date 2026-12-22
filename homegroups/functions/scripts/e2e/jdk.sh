# shellcheck shell=bash
# Sourced by e2e-emulators.sh. firebase-tools >= 15 needs JDK 21+.
#
# ensure_jdk21: returns 0 when `java` is 21+, else selects a Homebrew
# openjdk@21 (exporting JAVA_HOME and PATH), else prints why and returns 1.
# Safe under `set -euo pipefail`: a missing java, or the macOS /usr/bin/java
# stub (which exits 1), falls through to the fallback instead of aborting.
# HG_E2E_JDK_PREFIXES overrides the Homebrew prefixes searched (for tests).

ensure_jdk21() {
  local cur prefix home
  cur="$( (java -version 2>&1 || true) | sed -n 's/.*version "\([0-9]*\).*/\1/p' | head -1 || true)"
  if [[ -n "${cur}" && "${cur}" -ge 21 ]]; then
    return 0
  fi
  for prefix in ${HG_E2E_JDK_PREFIXES:-/opt/homebrew /usr/local}; do
    home="${prefix}/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
    if [[ -x "${home}/bin/java" ]]; then
      export JAVA_HOME="${home}"
      export PATH="${home}/bin:${PATH}"
      echo "▶ Using JDK 21 at ${JAVA_HOME} (java on PATH was ${cur:-missing})."
      return 0
    fi
  done
  echo "✗ firebase-tools needs JDK 21+ (java on PATH is ${cur:-missing}). Install one: brew install openjdk@21" >&2
  return 1
}
