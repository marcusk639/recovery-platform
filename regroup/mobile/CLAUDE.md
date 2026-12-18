# CLAUDE.md

Regroup is a React Native 0.88.1 (React 19.3, New Architecture, Hermes) sober living house management app for iOS and Android, backed by Firebase (Firestore, Auth, Functions, Messaging). Cloud Functions live in `../functions/` (sibling directory within the recovery-platform monorepo).

> **Codename:** the app's internal name is `rats` (`app.json` `name`/`displayName`, iOS target) — a legacy identifier retained for App Store / Play Store / Firebase continuity. Canonical product name is **Regroup**; don't rename the `rats` identifier without coordinating native + store config changes.

## Commands

```bash
# Tests
npm test                              # unit tests
npx jest path/to/file.test.tsx        # single file
npm run test:coverage                 # with coverage
npm run test:integration              # needs emulators — see below
npm run test:rules                    # needs emulators — see below
npm run maestro:smoke:ios             # Maestro e2e smoke (needs E2E_TEST_PASSWORD); see below

# Dev
npm run ios                           # iPhone 14 Pro simulator
npm run android
npm run pod:install                   # CocoaPods
npm run lint
npm run typecheck                     # / typecheck:ratchet
npm run deploy:rules                  # firestore rules + storage ONLY
npm run deploy:indexes                # indexes are NOT in deploy:rules
npm run check:env                     # bundled env vars present (STRIPE_PUBLISHABLE_KEY)
npm run check:env:release             # + release-guard rules and GOOGLE_MAPS_API_KEY
```

`check:env` (`scripts/check-release-env.js`) checks the shell plus `.env`. Both modes fail if `E2E_VARIANT` is set, or if `STRIPE_PUBLISHABLE_KEY` is unset or not a `pk_` key. `--release` adds the release guard's Stripe-key rule (`pk_live_` only) and is the only check that `GOOGLE_MAPS_API_KEY` is set. No build runs it, so run it by hand before a store build.

## Android e2e build types

E2E runs on Maestro only (Detox was retired). The design of record is `../../docs/superpowers/specs/2026-11-06-regroup-launch-reboot-design.md`; flows are in `maestro/flows/`, and how to build and run them is in `maestro/README.md`. CI runs no regroup Maestro flow: the old `maestro-smoke` job drove the production-config debug APK and was made build-only on 2026-11-06 (`regroup-android-build`).

```bash
cd android && ./gradlew assembleE2eEmulator assembleE2eStaging assembleRelease
../scripts/verify-android-variants.sh   # checks package, label, bundle marker, Firebase project, cleartext
```

- `e2eEmulator` (`com.regroup.app.e2e.emu`, project `demo-regroup-e2e`, committed config) and `e2eStaging` (`com.regroup.app.e2e.stg`, project `regroup-e2e`) are release builds signed with the debug key. Each bundle task sets `E2E_VARIANT` itself; release bundles run with it removed. Never put `E2E_VARIANT` in `.env` (babel.config.js refuses it).
- `e2eStaging` copies its `google-services.json` from `~/.config/regroup-e2e/google-services.e2e-staging.json` and fails without it. So does `./gradlew assemble`, or any other task that covers all variants.
- Maestro refuses non-e2e builds: every flow starts with `maestro/subflows/guard-e2e-app.yaml`, and the runners call `maestro/scripts/e2e-build-guard.js` (app id, bundle marker, and no production build installed on the device). Never pass `APP_ID=com.rats.dev` or `com.regroup.app`.
- iOS: the configurations `E2EEmulator` (`com.rats.dev.e2e.emu`) and `E2EStaging` (`com.rats.dev.e2e.stg`), schemes `rats-e2e-emulator` / `rats-e2e-staging`; check builds with `scripts/verify-ios-variants.sh`. On iOS the emulator variant means the `E2EEmulator` configuration: `react-native-launch-arguments` is linked only into the e2e configurations (`react-native.config.js`), so a Debug build served by a Metro started with `E2E_VARIANT` fails with that module's LINKING_ERROR. `E2EStaging` copies `~/.config/regroup-e2e/GoogleService-Info.e2e-staging.plist` and fails without it.
- Release guard (`scripts/release-guard.js`): an Android `release` build (`assembleRelease`/`bundleRelease`) and every iOS configuration other than Debug and `E2E*` (Release, archives) fail unless the shipped Firebase config is `phoenix-cleanhouse` and `STRIPE_PUBLISHABLE_KEY` is `pk_live_…`, with `E2E_VARIANT` unset. The key is resolved as the bundle resolves it: exported in the build shell, then (iOS) `ios/.xcode.env.local`, then `.env`. Prefer exporting it for the store build: an e2e build refuses a `pk_live_` key (babel.config.js at bundle time, `E2ELiveStripeKey` at startup), so a live key left in `.env` breaks every e2e build until you export `STRIPE_PUBLISHABLE_KEY=pk_test_…` for it.
- Bundled values are a Gradle input: every Android bundle task takes `build/bundled-env/<variant>/bundled-env.sha256` (a digest of `STRIPE_PUBLISHABLE_KEY`, `RATS_WEB_URL`, `GOOGLE_MAPS_API_KEY` from the shell and `.env`; `scripts/bundled-env.js`), so changing one re-bundles. Metro has no such input: a Metro started with `E2E_VARIANT` (or a different key) keeps the old inlined values in its transform cache, so restart it with `npm start -- --reset-cache`.

## Release

Store builds are manual; no lane builds them.

| Platform | Bundle / package id | Version (build) | Source                                                                                |
| -------- | ------------------- | --------------- | ------------------------------------------------------------------------------------- |
| iOS      | `com.rats.dev`      | 1.54 (41)       | `ios/rats.xcodeproj/project.pbxproj` (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`) |
| Android  | `com.regroup.app`   | 0.56 (40)       | `android/app/build.gradle` `defaultConfig` (`versionName`, `versionCode`)             |

- **fastlane** (`fastlane/Fastfile`, `Appfile`): three lanes. `ios metadata` (deliver, metadata and screenshots, no binary), `ios beta` (pilot uploads a prebuilt IPA from the hardcoded path `/tmp/regroup-export/rats.ipa`), and `android metadata` (supply, internal track, no APK/AAB). There is no build lane: archive and export the IPA yourself first. No App Store Connect auth is configured in the repo (no API key), so `deliver`/`pilot` need one from the environment or an interactive Apple ID sign-in. `beta` also passes `apple_id` an email address, where pilot expects the app's numeric Apple ID; check it before the first upload. The `screenshots/` directories the metadata lanes read are not committed. Android uses `fastlane/google-play-key.json` (gitignored).
- **Android upload signing**: the `release` signing config reads the Gradle properties `MYAPP_UPLOAD_STORE_FILE`, `MYAPP_UPLOAD_STORE_PASSWORD`, `MYAPP_UPLOAD_KEY_ALIAS` and `MYAPP_UPLOAD_KEY_PASSWORD` (e.g. in `~/.gradle/gradle.properties`). Its keystore is filled in only when `MYAPP_UPLOAD_STORE_FILE` is set, but the release build type always uses it, so **without them a release build fails**: `assembleRelease` stops at `packageRelease` (`SigningConfig "release" is missing required property "storeFile"`); `bundleRelease` signs through the same config, so expect it to fail too. To check a release APK locally (e.g. `scripts/verify-android-variants.sh release`), pass the debug keystore as those four properties on the command line (`-PMYAPP_UPLOAD_STORE_FILE=debug.keystore`, password `android`, alias `androiddebugkey`) and never upload that artifact. Nothing reads an `android/keystore.properties`.
- **Sentry privacy (S15)**: `beforeSend` rebuilds every JS event with the allowlist scrubber shared with web and functions (`src/config/sentryScrub.ts`, one of four identical copies tested from `../functions/src/__tests__/util/sentryScrub.test.ts`; change all four together) plus a few device facts (`src/config/sentryPrivacy.ts`). No breadcrumbs in JS or native (`maxBreadcrumbs: 0`), no tracing, no extras, user or request. `logException(error, label)` sends the label as the `context` tag: a short fixed label, never a person's details. `src/util/__tests__/logExceptionLabels.test.ts` (scan in `logLabelScan.ts`) is a tripwire, not a proof; the scrubber is the real control. It fails on free text that could reach Sentry: a `logException` label, any text argument of an Error built anywhere in app code, text or a `.message`/`.name`/`.email`-style property passed as the error, direct `Sentry.*` calls outside `src/util/logging.ts`, the text given to listed message helpers, and any `@sentry/*` import outside `SENTRY_IMPORT_FILES` (App.tsx, util/logging, config/sentry*, services/operator-setup). Interpolation is allowed only for an allowlist keyed by file and function (step names, ids, counts, error codes). It cannot see types: a plain variable passed as the error is assumed to be an error, and an UPPER_CASE identifier a fixed constant. Dev builds don't report, so check a Sentry change with a release build. A new tag needs adding to `MOBILE_TAG_KEYS`, or it is dropped. Native crashes, ANRs and app hangs bypass the JS scrubber (native stack, reason text, device context and the native SDK's per-install `user.id`). `src/config/__tests__/sentrySdk.test.ts` runs the real SDK with these options.
- **Sentry**: the DSN is hardcoded in `src/config/sentry.ts`; only store and release builds report: dev (`__DEV__`) and e2e builds get no DSN and `enabled: false` (owner, 2026-12-02: dev builds use production Firebase). iOS source-map and debug-file uploads (the "Bundle React Native code and images" and "Upload Debug Symbols to Sentry" phases in `project.pbxproj`) are skipped for `E2E*` configurations, when `SENTRY_DISABLE_AUTO_UPLOAD=true`, or when neither `ios/sentry.properties` (gitignored) exists nor `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN` are all set (a token alone doesn't count: some tools export one globally). Android disables the upload tasks for e2e build types (`build.gradle`); for a release bundle, `@sentry/react-native`'s `sentry.gradle.kts` (8.33) runs sentry-cli with `android/sentry.properties` if present, else the same variables, and does not skip without them. `npm run check:env:release` fails until uploads are configured for both platforms (`scripts/sentry-upload-config.js`), or `SENTRY_DISABLE_AUTO_UPLOAD=true` opts out. Setup: `../docs/operations/environment-and-secrets.md` ("Mobile source maps and debug symbols").
- Run `npm run check:env:release` before a store build; the release guard (above) also runs inside the build.
- **Bump `src/config/appVersion.ts` with every release**, with the version above: the minimum-version gate (`src/components/version-gate/`, the public `getAppConfig` callable) compares it with the server's `config/app.minVersion`, and `scripts/app-version.test.js` fails while it differs from `Info.plist`, `MARKETING_VERSION` or `versionName`. The gate fails open; how to set the minimum is in `../functions/CLAUDE.md`.

## Emulator-backed suites

Both configs exist again (they were unrunnable: `regroup/.gitignore` ignored all
JavaScript, so neither could be committed). Run them through `emulators:exec` so
the emulators are guaranteed rather than assumed. CI runs both on every PR, with these commands
(`ci.yml` jobs `regroup-mobile-rules` and `regroup-mobile-integration`):

```bash
# Security rules — 874 tests in 47 suites (2026-11-27). Needs firestore, storage AND auth; with firestore
# alone the storage suite fails on grpc connection errors.
cd firebase && firebase emulators:exec --only firestore,storage,auth \
  --project demo-test \
  "cd .. && npx jest --config jest.config.rules.js --no-coverage --forceExit"

# Integration — needs firestore + auth. All 57 pass, in band or in parallel
# (decision record Appendix A; §4 item 6 and the 20 stale failures fixed 2026-11-14).
cd firebase && firebase emulators:exec --only firestore,auth \
  --project demo-test \
  "cd .. && npx jest --config jest.config.integration.js --runInBand --no-coverage --forceExit"
```

Rules, storage rules and indexes live in `mobile/firebase/` (`firestore.rules`, `storage.rules`, `firestore.indexes.json`; rules tests in `firebase/__tests__/`). The project pin is `../.firebaserc`; there is no `.firebaserc` here. `firebase/firebase.json` references `database.rules.json`, which does not exist.

Integration tests alias `firebase-setup` to `src/integration/firebase-admin-setup.ts`;
unit tests alias it to the mock. Getting that wrong makes every integration test
fail on reads.

## Platform libraries (since the RN 0.88 upgrade)

Measured on the upgrade branch: Jest 5,998 tests in 402 suites; `typecheck:ratchet` baseline 121. Decisions and evidence: `docs/build/react-native-0.88-upgrade.md`.

- **Firebase:** RNFirebase 26.4.1, modular API only (`.claude/rules/firebase.md`).
- **Notifications:** `react-native-notify-kit` 10.10.0. one Android channel, `default-channel-id` ("General"), for server pushes and rent reminders; the rent reminder is a trigger notification (`src/services/notifications/rentReminder.ts`) on the house's cadence (S9b: monthly houses 9am three days before the 1st, every other house the Friday before Monday; one per guest, rescheduled by GuestHome); iOS foreground presentation is set in `firebase.json`. Taps (S9a): `notificationTaps.ts` collects them from RNFirebase (`getInitialNotification`, `onNotificationOpenedApp`) and notify-kit (`getInitialNotification`, foreground and background `PRESS`; the background handler is registered in `index.js`), and Splash delivers each as an app link of kind `notification`, held while signed out. `notificationTap.ts` opens the message data's `screen` (the server's `PushScreen` list, `functions/src/util/pushTarget.ts`; keep the two equal) for its role only, once the signed-in navigator shows; anything else stays on the start screen. A push that names a house (`houseId`) needs the role in that house by the ID token's claims (resident screens: the guest claim, in the account's own house), and the app first switches the selected house to it with the house switcher's `selectHouseById` (`notificationTapEnv.ts`); a house without that claim is never selected (claims are the ID token's, so one from before a removal can still select the house until the claims-updates refresh lands; the callables read live claims and refuse it, while the rules accept that token as they do everywhere in the app until it refreshes). `webBilling` (the operator's subscription pushes) opens `openWebBilling('my-account')`, the paywall's link-out, for an account that owns a subscription (`subscriptionMetadata.subscriptionId`).
- **Push tokens:** Splash registers this device's FCM token on the signed-in user (`users/{uid}.messagingToken`, arrayUnion, with `messagingTokenAddedAt: serverTimestamp()`, which the rules refuse to be later than the server's time; `services/messagingToken.ts`), only for a real account: never for an anonymous session (owner decision 2026-12-02; Splash asks for push permission only when neither the user doc nor Firebase Auth's user is anonymous, and the `addMessagingToken` thunk refuses either, quietly), and never while logging out. Sign-up converts the anonymous session in place (`createUser` clears `state.anonymous`) and gets its token then. The `logout` thunk first runs `releaseDevicePushToken` (`services/pushTokenRelease.ts`, M8): arrayRemove of this device's token from the user, plus `deleteToken`, side by side after reading the token, each step bounded at 2 s (at most 4 s in all), best effort (never blocks the sign-out, never logs the token; inert on the portal), so the next account signed in here doesn't get this one's pushes and Splash registers a fresh token for it. If both fail offline, the server's `onUserPushTokenClaim` takes the token off the old account once the next one registers it (`../functions/CLAUDE.md`). Maestro can't check FCM delivery: the device check is DEVS-027 in `docs/e2e/coverage-matrix.md`.
- **Keyboard:** `react-native-keyboard-controller` 1.22.9 (`src/components/rats-keyboard/`). A modal or native-stack modal route renders its own `RatsKeyboardToolbar` (iOS Prev/Next/Done); the root has one too. keyboard-manager and keyboard-aware-scroll-view are gone.
- **Modal:** `react-native-modal` 13.0.2 with `patches/react-native-modal+13.0.2.patch` (RN 0.88 removed `InteractionManager`); applied by `postinstall`.
- **Icons:** per-family `@react-native-vector-icons/fontawesome5`, `/ionicons`, `/material-icons`.
- **Stripe:** `@stripe/stripe-react-native` 0.83.0 (0.84 needs dynamic frameworks; RNFirebase needs static). Sentry: `@sentry/react-native` 8.
- **Android edge-to-edge:** screens and FABs outside a tab bar or header add `useSafeAreaInsets()` themselves.

## Universal Rules

**Error logging** — Always `logException(error)` from `src/util/logging.ts`. Never `console.error` or `console.log` in production code.

**Debug loggers** — Use `src/util/simple-debug-logger.ts` (it is `__DEV__`-guarded). The old `debug-logger.ts`, which persisted full user objects to device storage (a PII leak), was deleted in e044fc5c; don't bring it back. Crashlytics is removed (zero call sites) — Sentry via `logException` is the only error sink.

**Imports** — No `@/` path alias in source files; use relative paths. `@/` works in Jest tests only.

**Firebase auth singleton** — `auth.currentUser` (not `auth().currentUser`). `auth` is the modular `Auth` instance exported by `firebase-setup.ts`.

## Detailed Guidelines

- [Architecture](.claude/rules/architecture.md) — provider tree, state management, navigation, entities, domain concepts
- [Firebase / Firestore](.claude/rules/firebase.md) — collection refs, timestamps, transactions, React Query, security rules
- [Testing](.claude/rules/testing.md) — Jest setup, Firebase mocks, integration tests, Maestro E2E
- [Conventions](.claude/rules/conventions.md) — commits, component patterns, imports, selectors, known gotchas
