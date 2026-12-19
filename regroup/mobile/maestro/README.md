# Regroup Maestro E2E

Black-box flows that drive the app on a simulator against the local Firebase emulators.

## Coverage

What the suite must prove is listed in [`docs/e2e/coverage-matrix.md`](../docs/e2e/coverage-matrix.md), the launch acceptance checklist. Update a row's `Status` and `Covered by` in the same PR as the flow that covers it; `node scripts/coverage-matrix-check.js` validates it.

## Which app build

**The production guard.** Maestro must never drive a production build: every launch or logout of `com.rats.dev` / `com.regroup.app` signs in anonymously against `phoenix-cleanhouse`. Every flow starts with `maestro/subflows/guard-e2e-app.yaml`, which refuses an `APP_ID` that doesn't end in `.e2e.emu` / `.e2e.stg` before anything launches. `run-flows.sh` and the `npm run maestro:*` scripts also run `maestro/scripts/e2e-build-guard.js`, which checks the installed bundle's E2E marker and refuses while `com.rats.dev` or `com.regroup.app` is installed on the device (a deep link could open it). Keep production builds off test simulators and emulators. A new flow must start with the guard subflow (`maestro/scripts/__tests__/flows-guarded.test.js` fails otherwise).

Only the **E2EEmulator** build (`com.rats.dev.e2e.emu`, Firebase project `demo-regroup-e2e`) connects to the emulators (`src/config/firebase-emulator.ts`, fail-closed). Debug and Release builds use real Firebase, so never run these flows against them: they would sign the test accounts in to production.

Build and install it on the simulator (it embeds its JS bundle, so Metro is not needed):

```sh
xcodebuild -workspace ios/rats.xcworkspace -scheme rats-e2e-emulator -configuration E2EEmulator \
  -sdk iphonesimulator -destination "platform=iOS Simulator,id=$SIM_UDID" -derivedDataPath build/e2e build
xcrun simctl install "$SIM_UDID" build/e2e/Build/Products/E2EEmulator-iphonesimulator/rats.app
```

## A new test house

With the manual-testing emulators running (`scripts/test-prep.sh`), this creates a new house with three residents and prints their sign-in emails. Each run makes a new house, and the password is `E2E_TEST_PASSWORD`.

```sh
cd regroup/e2e && E2E_TEST_PASSWORD=<the local password> npm run e2e:new-house
```

The operator is seeded: the account, the user and admin docs, and an active subscription, so there's no Stripe checkout. The house and the residents go through the real path: `createHouses`, invitations, `redeemInvitation`, then the app's writes through the security rules. Its test is `npm run test:payments -- newHouseWithGuests`.

## Credentials

Flows read the shared test password from `E2E_TEST_PASSWORD`; it is never committed. Export it before running, e.g. `export E2E_TEST_PASSWORD="$(cat ~/.config/regroup-e2e/e2e-test-password)"`, and pass `-e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD"` to `maestro test`.

Flows that load Stripe data (the payment dashboard in `operator-manual-payment`, the PaymentSheet in `guest-rent-payment`) also need:

- `regroup/functions/.secret.local` (gitignored) with the **e2e sandbox's** `STRIPE_SECRET_KEY`, read by the functions emulator. The payment suite below needs the **regroup-local** values in this file and refuses anything else. The file belongs to the checkout, so run the payment suite from a separate worktree rather than switching values back and forth;
- `E2E_STRIPE_ACCOUNT_ID`, a test-mode connected account in that sandbox, exported before seeding. Without it the seed uses a placeholder and says so, and those screens fail to load.
- `STRIPE_PUBLISHABLE_KEY`, that sandbox's `pk_test_` key, exported when building the app. It is inlined into the JS bundle, and without it the PaymentSheet fails with "You did not provide an API key". For example `export STRIPE_PUBLISHABLE_KEY="$(cat ~/.config/regroup-e2e/stripe-e2e-publishable-key.txt)"`.

## Run

```sh
./scripts/test-prep.sh                        # repo root: builds functions, starts the
                                              # demo-regroup-e2e emulators, seeds, keeps running
cd regroup/mobile
maestro/scripts/run-flows.sh --sim "$SIM_UDID"                       # whole suite
maestro/scripts/run-flows.sh guest-rent-history --sim "$SIM_UDID"    # one flow
```

On Android (`run-flows.sh` is iOS-only), build `./gradlew assembleE2eEmulator` in `android/`, install `app/build/outputs/apk/e2eEmulator/app-e2eEmulator.apk` (`com.regroup.app.e2e.emu`, reaches the host emulators through `10.0.2.2`), seed with `maestro/scripts/reset-and-seed.sh`, then run a flow with `maestro --device emulator-5554 test -e APP_ID=com.regroup.app.e2e.emu -e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD" maestro/flows/<flow>.yaml`.

On Android, run `adb shell am force-stop com.regroup.app.e2e.emu` and wait a few seconds before each flow. Without it, a flow's clear-data restart can collide with the previous run's cleanup: Android kills the new process and the flow sees a blank screen until it times out (`Destroy timeout of remove-task` in logcat). In one set of 11 flows this happened 3 times without the pause and not at all with it.

`run-flows.sh` re-seeds once up front (`--no-seed` skips it) and resets the simulator Keychain before each flow, because iOS keeps the Firebase session across `clearState`.

## Device-pass suites (#160)

The parts of the RN 0.88 device pass that a simulator or emulator can prove. What still needs a phone is in `regroup/docs/operations/manual-tasks/2026-11-11-rn-0.88-device-runbook.md`. Each needs the emulators up and seeded, as above. They aren't in the default suite: some need a staged file, a particular emulator image, or a driver script.

| Pass row | What                                                                                                                                                                                                                                        | How to run                                                                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3        | Rent reminder scheduled for Friday 09:00, fires on `default-channel-id`, cancelled when nothing is owed (Android)                                                                                                                           | `maestro/scripts/rent-reminder.sh --device emulator-5554` (firing needs a rootable `google_apis` image; it moves the emulator clock and puts it back)                                           |
| 3        | Pushes, Android: real FCM on the E2EStaging build (regroup-e2e) with the server's message shapes; resident push in the foreground and background and admin push in the background shown on `default-channel-id`, data-only push keeps the app running  | `maestro/scripts/push.sh --device <serial>` (the e2eStaging APK installed; makes a staging operator, or set `PUSH_EMAIL` / `PUSH_PASSWORD`; needs `~/.config/regroup-e2e/service-account.json`) |
| 3        | Pushes, iOS: `xcrun simctl push` to the E2EEmulator build; resident and admin banners show, app open and in the background. The simulator refuses silent pushes, so a data-only push needs a real iPhone (handling only, not APNs delivery) | `maestro/scripts/push.sh --sim <udid>` (reads the banner off screenshots with macOS Vision, `maestro/scripts/ocr-text.swift`: SpringBoard banners aren't in Maestro's hierarchy)                |
| 4        | Document upload through the system picker, and a cancelled picker                                                                                                                                                                           | `maestro/scripts/stage-picker-files.sh --platform <ios\|android> --device <id>`, then the `device-document-upload` flow                                                                         |
| 4        | Compliance PDF export (Android share sheet; the iOS "unavailable" notice)                                                                                                                                                                   | `device-pdf-export`                                                                                                                                                                             |
| 5        | Date picker, modal swipe dismiss, stat charts, house search with location, Android back                                                                                                                                                     | `device-date-picker`, `device-modal-swipe`, `device-stat-charts`, `device-house-search-location`, `device-android-back` (Android)                                                               |
| 5        | Keyboard: the focused field stays above the keyboard on the audited screens                                                                                                                                                                 | `maestro/scripts/keyboard.sh --platform <ios\|android> --device <id> [field ...]`                                                                                                               |
| 6        | Edge-to-edge: no text or tappable view under the status or navigation bar                                                                                                                                                                   | `maestro/scripts/edge-to-edge.sh --device <serial> [screen ...]`, on API 35+ and on API 30                                                                                                      |
| 7        | Resume from the background keeps the screen                                                                                                                                                                                                 | `device-resume-background`                                                                                                                                                                      |
| 8        | Activity times under Hermes `Intl` match the host-computed text                                                                                                                                                                             | `device-activity-time`                                                                                                                                                                          |
| 8        | A DST boundary: complaint times 90 minutes either side of the host zone's last two DST changes match the host-computed text                                                                                                                 | `device-dst-complaints` (writes four complaints to the seeded house and removes them; needs a host zone with DST)                                                                               |

`device-open-screen.yaml` and `device-keyboard-field.yaml` open one screen or field (`-e SCREEN=…` / `-e FIELD=…`) and stop; the drivers inspect what they leave on screen with `check-insets.js` and `check-keyboard.js`.

The Storage emulator writes upload chunks under `$TMPDIR/firebase/storage/blobs`, and every emulator suite that starts Storage recreates that folder. If another suite (another worktree, the portal tests) starts while an upload is running, the Storage emulator crashes. Give `test-prep.sh` its own short `TMPDIR` when suites run side by side, such as `TMPDIR=$HOME/.cache/rg-emu/`. Keep it short: the functions emulator puts its worker sockets there, and macOS refuses socket paths over 104 characters, so with a long `TMPDIR` the triggers fail with `EADDRINUSE` and no week summaries are written.

## Seed data

`maestro/scripts/reset-and-seed.sh` runs `maestro/scripts/seed/index.js`. It wipes the emulators and writes the accounts from `e2e/setup/testAccounts.json` (uids `e2e-<id>`), the test and Oxford houses, activities, a dispute, and payments. It refuses any project that is not `demo-` and any non-loopback emulator host (`seed/guard.js`).

Payments (`seed/docs.js`): resident A has card payments of $22.22, dated 30 days after the seed, and $11.11, five days old. Resident B has $77.77. They are stored as the webhook writes them, with a Timestamp `createdAt`.

Staff below the owner on the test house: `test-staff-manager@rats-e2e.com` (house-roles tier `manager`) and `test-peer-leader@rats-e2e.com` (tier `peerLeader`), each with the admin claim and an admins record that owns nothing (`seed/docs.js` `staff()`). `test-manager@rats-e2e.com` is the house's owner despite its name.

A role-less account: `test-no-role@rats-e2e.com` has no claims and no resident, staff or operator record (`seed/rolelessAccount.js`), so the app routes it to the landing screen still signed in (`landing-signed-in-sign-out.yaml`, AA-30).

Also seeded: a pending application `test-app-1` ("Test Applicant") in the test house, and one upcoming business meeting `e2e-meeting-1` in the Oxford house. `operator-guest-import.yaml` picks `maestro/fixtures/guests.csv` (two fictional residents, one with a quoted comma); `stage-picker-files.sh` stages it beside the PDF.

## Writing flows

- iOS merges a row's child labels into one accessibility label, often prefixed with an icon glyph: match text with `.*Name.*`.
- A pushed screen covers the tab bar. To sign out from one, relaunch with `launchApp: { stopApp: true }` (the session is kept), wait for `house-tab`, then run `subflows/logout.yaml`.
- Elements below the fold need `scrollUntilVisible` before a tap.
- Android leaves some text out of the accessibility tree (the manual payment modal's title, for one). Wait on a testID, and branch with `runFlow: when: platform:` where the platforms need different steps.
- `childOf` a plain `View` testID doesn't resolve on iOS. To pin a value to its place, combine `below:` and `above:` text selectors (`operator-balances.yaml`). Maestro text is a regex: escape `$` and `.` in amounts.
- A screen that renders while its modal is still sliding in can lose a tap: `waitForAnimationToEnd` first, or `retryTapIfNoChange`.
- Android's document picker opens on Recent, which may not list a pushed file: go to Downloads through "Show roots" (`operator-guest-import.yaml`).
- Expected values that depend on seeded data are computed from the emulator in a `runScript` (`maestro-js/house-outstanding.js`, `maestro-js/count-where.js`), not typed into the flow.
- The emulators bind to `127.0.0.1` only (`regroup/firebase.e2e.json`); they have no auth and the functions emulator holds the sandbox Stripe key.

## Meeting directory

The meeting finder searches recovery-api's directory. `scripts/test-prep.sh` starts a local recovery-api emulator (functions :5002, firestore :8082, project `demo-recovery-api`) and seeds fake meetings from `maestro/scripts/seed/directory.js`, near Austin and Cupertino, for every provider and day. Regroup's emulator reaches it through `RECOVERY_API_BASE_URL` in `regroup/e2e/launch-config.json` and a made-up shared `RECOVERY_PLATFORM_API_KEY`. Test runs never touch the real directory. Run `recovery-api`'s `npm ci` once per checkout, and set a simulator's location with `xcrun simctl location <udid> set 30.2672,-97.7431`.

Staging and production read the same `RECOVERY_API_BASE_URL` setting, pointing at the deployed directory on `recovery-platform-e6cb3`, and need `RECOVERY_PLATFORM_API_KEY` in their Secret Manager.

## Payment suite (server layer)

Real Stripe objects against the emulators, with events delivered by the test, so duplicates, ordering and late delivery are all testable locally. Plan: `docs/superpowers/plans/2026-11-08-regroup-launch-p6-payment-suites.md` (from the repo root). Rows: `SUB-*` and `RENT-*` in `regroup/mobile/docs/e2e/coverage-matrix.md`.

**Needs:** Node 22, bash, `lsof`, firebase-tools (`firebase emulators:exec`) and Java 21 for the emulators.

**One-time setup:**

1. Create a Stripe sandbox named `regroup-local` with Connect on and **no webhook endpoints**. The e2e sandbox's endpoints point at staging, so its events would write there. `assertLocalSandbox` refuses any endpoint, and any account but the one in `E2E_LOCAL_SANDBOX_ACCOUNT_ID` (`regroup/e2e/src/stripeSandbox.ts`). That is the owner's sandbox; to use your own, change the constant to your sandbox's id in your branch.
2. Make sure the sandbox's default API version is `shared.STRIPE_API_VERSION` in `regroup/e2e/launch-config.json`. Stripe renders listed events in the account's version, and the harness refuses events in any other version, since production wouldn't receive them.
3. Save its secret key to `~/.config/regroup-e2e/stripe-local-secret-key.txt`, one long random `whsec_` value to `~/.config/regroup-e2e/stripe-local-webhook-secret.txt` (the platform endpoint) and a different one to `~/.config/regroup-e2e/stripe-local-connect-webhook-secret.txt` (the Connect endpoint), all mode 600. The suite signs the events it delivers, so any values work, but the two must differ: with one value for both, a Connect handler that verified with the platform secret would still pass (`connectWebhook.server.test.ts`).
4. In the worktree's `regroup/functions/.secret.local`, set `STRIPE_SECRET_KEY` to that key, `STRIPE_TEST_WEBHOOK_SECRET` to the platform value and `STRIPE_CONNECT_TEST_WEBHOOK_SECRET` to the Connect value, one line each. Leave out `SENDGRID_API_KEY`, so tests can't send email. The emulator charges with this file, not the harness's, so setup and every Stripe suite check all three against the files from step 3 before anything runs (`assertEmulatorSecrets`).

**Run:**

```sh
cd regroup/e2e
npm ci
(cd ../functions && npm ci)
npm run test:payments                        # everything, about 10 to 15 minutes
npm run test:payments -- harness             # files matching a name
npm run test:payments -- -t "SUB-040: the same"   # tests matching a name
```

The first run provisions prices and a test Connect account in the sandbox (`scripts/stripe-local-setup.ts`). Stripe's test values usually verify the account at once. If charges or payouts aren't enabled yet, the setup stops and says so; wait a few minutes and run again.

**Its own emulators:** project `demo-regroup-payments`, ports in `regroup/firebase.payments.json`, and env file `functions/.env.demo-regroup-payments`, written on every run. A run never touches the manual-testing emulators' `.env.demo-regroup-e2e`, so the emulators from `test-prep.sh` can stay up and `e2e:preflight` stays clean. They do share the checkout's `functions/lib`, which the run rebuilds, and `functions/.secret.local` (see Credentials).

**Nightly in CI:** `.github/workflows/regroup-payment-suite.yml` runs the whole suite every night against a separate Stripe sandbox of its own, so it never shares `regroup-local` (or its clock sweep) with a local run. `assertLocalSandbox` accepts that sandbox, named by `E2E_CI_SANDBOX_ACCOUNT_ID`, only when `GITHUB_ACTIONS` is `true`, and refuses `regroup-local` there; the test-key and no-webhook-endpoint checks still apply. The secret and variable it needs are in `regroup/docs/operations/environment-and-secrets.md`. Each run uploads the Jest output and emulator logs as an artifact.

**Expected failures:** rows the product doesn't satisfy yet stay red. They're `fail` in the coverage matrix, with the issue each waits on in PR #214.

**Leftovers:** test clocks are deleted after each suite, and the setup sweeps any older than an hour. Customers, subscriptions and payments stay in the `regroup-local` sandbox; delete its test data in the Stripe Dashboard when it gets large.

**Time:** a Stripe test clock moves Stripe's time only. Functions and the app keep reading `Date.now()`, so test expiry by writing a past deadline to Firestore. The kill-switch test waits out the switch's 60-second cache twice.

**`admin.firestore.FieldValue` under the emulator:** firebase-tools hands out `admin.firestore` through `.bind()`, which drops its properties, so webhook handlers and `getStripeAccountStatus` throw there. Production has no such wrapper. `regroup/e2e/emulator/preserve-admin-statics.js` restores them through `NODE_OPTIONS`.

## Staging operator for manual testing

For testing by hand on a phone, `regroup/e2e` makes a new operator on staging (`regroup-e2e`) and subscribes them through Stripe for real, with a test card. Stripe there is in test mode, so it's a 7-day trial and no money moves.

```sh
cd regroup/e2e && npm ci
npm run e2e:staging-operator -- --house-type traditional --tier professional            # monthly
npm run e2e:staging-operator -- --house-type oxford --tier plus --interval year
```

- **Plans:** `traditional` with `starter`, `professional` or `enterprise`, and `oxford` with `standard` or `plus`. Oxford `network` isn't for sale, so it's refused.
- **What it does:** it signs up a fresh account each run, then writes its user doc the way the web's operator signup does. Then it calls `createOperatorSubscription` with `pm_card_visa`, and checks that the account can create houses. It prints the email and password, then you sign in on the **E2EStaging** build (`com.rats.dev.e2e.stg`), which lands on OrgSetup. It makes no house or residents.
- **Config:** it needs `~/.config/regroup-e2e/firebase-web-config.json`. It refuses any project other than `regroup-e2e`, and it holds no Stripe key.
- **Side effect:** each run makes staging email admin@regroup-app.com about a new subscription. Old accounts stay on staging.

### Checking the sign-in

`maestro/scripts/staging-operator-signin.sh` makes an operator the same way and signs it in on a simulator with `maestro/staging/operator-signin.yaml`. It passes when the app lands on OrgSetup with the house wizard, and fails if the plan-required panel shows. The flow is kept out of `maestro/flows/`, so the emulator suite never runs it. It needs the E2EStaging build, which reads its Firebase config from `~/.config/regroup-e2e/GoogleService-Info.e2e-staging.plist`:

```sh
cd regroup/mobile
xcodebuild -workspace ios/rats.xcworkspace -scheme rats-e2e-staging -configuration E2EStaging \
  -sdk iphonesimulator -destination "platform=iOS Simulator,id=$SIM_UDID" -derivedDataPath build/e2e build
xcrun simctl install "$SIM_UDID" build/e2e/Build/Products/E2EStaging-iphonesimulator/rats.app
maestro/scripts/staging-operator-signin.sh --sim "$SIM_UDID"                                  # traditional starter
maestro/scripts/staging-operator-signin.sh --sim "$SIM_UDID" -- --house-type oxford --tier plus
```

It prints the operator's credentials as `e2e:staging-operator` does, so the account can be used by hand afterwards.
