---
name: regroup-e2e-run
description: "Run Regroup's end-to-end tests: the Maestro flows on an iOS simulator or Android emulator against the local Firebase emulators, or the server-side payment suite. Usage: /regroup-e2e-run [flow] [--android] [--payments [filter]]"
disable-model-invocation: true
---

> **Unit:** `regroup/` (paths below are from the repo root unless they say otherwise).
> Source of truth: `regroup/mobile/maestro/README.md`. If it disagrees with this skill, follow the README and say so.

## Arguments

- `<flow>` (optional): one flow name from `regroup/mobile/maestro/flows/` (`.yaml` optional). Omit for the whole suite.
- `--android` (optional): Android emulator instead of the iOS simulator.
- `--payments [filter]` (optional): run the server payment suite instead of Maestro. No simulator needed.

## Never against production

Only the **E2EEmulator** build talks to the emulators: `com.rats.dev.e2e.emu` (iOS) or
`com.regroup.app.e2e.emu` (Android), project `demo-regroup-e2e`. Debug and Release builds
use real Firebase and would sign the test accounts in to production. Every flow starts
with the `guard-e2e-app` subflow, and `run-flows.sh` / the `maestro:*` scripts run
`e2e-build-guard.js`, which refuses while `com.rats.dev` or `com.regroup.app` is installed
on the device. If a guard refuses, stop and report it; don't work around it.

## Steps (Maestro)

1. **Credentials.** `E2E_TEST_PASSWORD` must be exported (the user's copy lives at
   `~/.config/regroup-e2e/e2e-test-password`; never print it). Flows that reach Stripe
   also need the e2e sandbox's `STRIPE_SECRET_KEY` in `regroup/functions/.secret.local`,
   `E2E_STRIPE_ACCOUNT_ID` exported before seeding, and `STRIPE_PUBLISHABLE_KEY` exported
   when the app was built. If any is missing, say which flows will fail and ask.

2. **Emulators.** Run the `monorepo-run-check` skill first: don't start these while
   another product's emulators run. Then, from the repo root, in the background:
   `./scripts/test-prep.sh` (builds functions, starts auth, firestore, storage and
   functions for `demo-regroup-e2e`, seeds, and keeps running). If a suite is already up
   it only re-seeds and exits.

3. **Build (confirm with the user first; it takes several minutes).** Skip if the
   E2EEmulator build is already installed.
   - iOS, from `regroup/mobile`: the `xcodebuild … -scheme rats-e2e-emulator -configuration
E2EEmulator` and `xcrun simctl install` commands in the README's "Which app build".
   - Android, from `regroup/mobile/android`: `./gradlew assembleE2eEmulator`, then install
     `app/build/outputs/apk/e2eEmulator/app-e2eEmulator.apk`.

4. **Run.**
   - iOS, from `regroup/mobile`: `maestro/scripts/run-flows.sh [<flow>] --sim "$SIM_UDID"`.
     It reboots the simulator, re-seeds once (`--no-seed` skips it), resets the Keychain
     before each flow and retries a dropped XCUITest driver once.
   - Android (run-flows.sh is iOS-only): `maestro/scripts/reset-and-seed.sh`, then per flow
     `adb shell am force-stop com.regroup.app.e2e.emu`, wait a few seconds, and
     `maestro --device emulator-5554 test -e APP_ID=com.regroup.app.e2e.emu -e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD" maestro/flows/<flow>.yaml`.
     Skipping the force-stop gives blank-screen timeouts (`Destroy timeout of remove-task`).

5. **Report.** Pass/fail per flow; for each failure, the step that failed, the last
   screen (Maestro's screenshot path) and whether it looks like an app bug, a flow bug or
   an environment problem (emulator down, missing key, driver drop). A flow that only
   passed after a retry is flaky: say so.

## Steps (`--payments`)

From `regroup/e2e`: `npm run test:payments` (or `npm run test:payments -- <filter>`).
It starts its own emulators on offset ports (`regroup/firebase.payments.json`, project
`demo-regroup-payments`), so the Maestro emulators can stay up. It needs the
**regroup-local** Stripe values in `regroup/functions/.secret.local` and refuses others;
that file belongs to the checkout, so run the payment suite from its own worktree rather
than swapping values. Report the Jest summary and each failing test's assertion.

## Notes

- Device-pass suites (pushes, pickers, keyboard, rent reminder) are not in the default
  suite: see the README's "Device-pass suites" table.
- A new flow must start with the guard subflow (`flows-guarded.test.js` fails otherwise),
  and its row in `regroup/mobile/docs/e2e/coverage-matrix.md` is updated in the same PR.
