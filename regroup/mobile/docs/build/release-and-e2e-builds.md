# Regroup mobile: e2e build types, release guard and store builds

Reference for building the e2e variants and the store builds of `regroup/mobile`. The short rules are in
[`../../AGENTS.md`](../../AGENTS.md); how to run the Maestro flows is in
[`../../maestro/README.md`](../../maestro/README.md). Moved here from the package's agent instructions.

## E2E build types

E2E runs on Maestro only (Detox was retired). The design of record is
`docs/superpowers/specs/2026-11-06-regroup-launch-reboot-design.md` at the repo root; flows are in `maestro/flows/`.
CI runs no regroup Maestro flow: the old `maestro-smoke` job drove the production-config debug APK and was made
build-only on 2026-11-06 (`regroup-android-build` in `.github/workflows/ci.yml`).

```bash
cd android && ./gradlew assembleE2eEmulator assembleE2eStaging assembleRelease
../scripts/verify-android-variants.sh   # checks package, label, bundle marker, Firebase project, cleartext
```

- **Android.** `e2eEmulator` (`com.regroup.app.e2e.emu`, project `demo-regroup-e2e`, committed config in
  `android/app/src/e2eEmulator/`) and `e2eStaging` (`com.regroup.app.e2e.stg`, project `regroup-e2e`) are release
  builds signed with the debug key. Each bundle task sets `E2E_VARIANT` itself; release bundles run with it removed.
  Never put `E2E_VARIANT` in `.env` (`babel.config.js` refuses it).
- `e2eStaging` copies its `google-services.json` from `~/.config/regroup-e2e/google-services.e2e-staging.json` and
  fails without it. So does `./gradlew assemble`, or any other task that covers all variants.
- **Maestro refuses non-e2e builds.** Every flow starts with `maestro/subflows/guard-e2e-app.yaml`, and the runners
  call `maestro/scripts/e2e-build-guard.js` (app id, bundle marker, and no production build installed on the
  device). Never pass a production app id (`com.rats.dev`, `com.regroup.app`) as `APP_ID`.
- **iOS.** The configurations `E2EEmulator` (`com.rats.dev.e2e.emu`) and `E2EStaging` (`com.rats.dev.e2e.stg`),
  schemes `rats-e2e-emulator` / `rats-e2e-staging`; check builds with `scripts/verify-ios-variants.sh`. On iOS the
  emulator variant means the `E2EEmulator` configuration: `react-native-launch-arguments` is linked only into the
  e2e configurations (`react-native.config.js`), so a Debug build served by a Metro started with `E2E_VARIANT`
  fails with that module's LINKING_ERROR. `E2EStaging` copies `~/.config/regroup-e2e/GoogleService-Info.e2e-staging.plist`
  (`scripts/ios-configure-e2e-bundle.sh`) and fails without it.
- **Bundled values are a Gradle input.** Every Android bundle task takes
  `build/bundled-env/<variant>/bundled-env.sha256` (a digest of `STRIPE_PUBLISHABLE_KEY`, `RATS_WEB_URL` and
  `GOOGLE_MAPS_API_KEY` from the shell and `.env`; `scripts/bundled-env.js`), so changing one re-bundles. Metro has no
  such input: a Metro started with `E2E_VARIANT` (or a different key) keeps the old inlined values in its transform
  cache, so restart it with `npm start -- --reset-cache`.

## Release guard

`scripts/release-guard.js` (Gradle task `regroupReleaseGuard`; iOS `scripts/ios-release-guard.sh`): an Android
`release` build (`assembleRelease`/`bundleRelease`) and every iOS configuration other than Debug and `E2E*` (Release,
archives) fail unless the shipped Firebase config is `phoenix-cleanhouse` and `STRIPE_PUBLISHABLE_KEY` is `pk_live_…`,
with `E2E_VARIANT` unset. The key is resolved as the bundle resolves it: exported in the build shell, then (iOS)
`ios/.xcode.env.local`, then `.env`. Prefer exporting it for the store build: an e2e build refuses a `pk_live_` key
(`babel.config.js` at bundle time, `E2ELiveStripeKey` in `src/config/firebase-emulator.ts` at startup), so a live key
left in `.env` breaks every e2e build until you export `STRIPE_PUBLISHABLE_KEY=pk_test_…` for it.

## Env checks

`npm run check:env` (`scripts/check-release-env.js`) checks the shell plus `.env`. Both modes fail if `E2E_VARIANT` is
set, or if `STRIPE_PUBLISHABLE_KEY` is unset or not a `pk_` key. `npm run check:env:release` adds the release guard's
Stripe-key rule (`pk_live_` only), is the only check that `GOOGLE_MAPS_API_KEY` is set, and fails until Sentry uploads
are configured for both platforms (`scripts/sentry-upload-config.js`) unless `SENTRY_DISABLE_AUTO_UPLOAD=true` opts
out. No build runs it, so run it by hand before a store build; the release guard also runs inside the build.

## Store builds

Store builds are manual; no lane builds them.

| Platform | Bundle / package id | Version source                                                                        |
| -------- | ------------------- | ------------------------------------------------------------------------------------- |
| iOS      | `com.rats.dev`      | `ios/rats.xcodeproj/project.pbxproj` (`MARKETING_VERSION`, `CURRENT_PROJECT_VERSION`) |
| Android  | `com.regroup.app`   | `android/app/build.gradle` `defaultConfig` (`versionName`, `versionCode`)             |

- **App version.** Bump `src/config/appVersion.ts` with every release: the minimum-version gate
  (`src/components/version-gate/`, the public `getAppConfig` callable) compares it with the server's
  `config/app.minVersion`, and `scripts/app-version.test.js` fails while it differs from `ios/rats/Info.plist`,
  `MARKETING_VERSION` or `versionName`. The gate fails open; how to set the minimum is in
  [`../../../functions/docs/server-switches.md`](../../../functions/docs/server-switches.md).
- **fastlane** (`fastlane/Fastfile`, `Appfile`): three lanes. `ios metadata` (deliver, metadata and screenshots, no
  binary), `ios beta` (pilot uploads a prebuilt IPA from the hardcoded path `/tmp/regroup-export/rats.ipa`), and
  `android metadata` (supply, internal track, no APK/AAB). There is no build lane: archive and export the IPA yourself
  first. No App Store Connect auth is configured in the repo (no API key), so `deliver`/`pilot` need one from the
  environment or an interactive Apple ID sign-in. `beta` also passes `apple_id` an email address, where pilot expects
  the app's numeric Apple ID; check it before the first upload. The `screenshots/` directories the metadata lanes read
  are not committed. Android uses `fastlane/google-play-key.json` (gitignored).
- **Android upload signing.** The `release` signing config reads the Gradle properties `MYAPP_UPLOAD_STORE_FILE`,
  `MYAPP_UPLOAD_STORE_PASSWORD`, `MYAPP_UPLOAD_KEY_ALIAS` and `MYAPP_UPLOAD_KEY_PASSWORD` (e.g. in
  `~/.gradle/gradle.properties`). Its keystore is filled in only when `MYAPP_UPLOAD_STORE_FILE` is set, but the release
  build type always uses it, so **without them a release build fails**: `assembleRelease` stops at `packageRelease`
  (`SigningConfig "release" is missing required property "storeFile"`); `bundleRelease` signs through the same config,
  so expect it to fail too. To check a release APK locally (e.g. `scripts/verify-android-variants.sh release`), pass
  the debug keystore as those four properties on the command line (`-PMYAPP_UPLOAD_STORE_FILE=debug.keystore`,
  password `android`, alias `androiddebugkey`) and never upload that artifact. Nothing reads an
  `android/keystore.properties`.

## Sentry DSN and uploads

- The DSN is hardcoded in `src/config/sentry.ts`; only store and release builds report: dev (`__DEV__`) and e2e builds
  get no DSN and `enabled: false` (owner, 2026-12-02: dev builds use production Firebase). Dev builds don't report, so
  check a Sentry change with a release build.
- iOS source-map and debug-file uploads (the "Bundle React Native code and images" and "Upload Debug Symbols to
  Sentry" phases in `project.pbxproj`) are skipped for `E2E*` configurations, when `SENTRY_DISABLE_AUTO_UPLOAD=true`,
  or when neither `ios/sentry.properties` (gitignored) exists nor `SENTRY_ORG`, `SENTRY_PROJECT` and
  `SENTRY_AUTH_TOKEN` are all set (a token alone doesn't count: some tools export one globally).
- Android disables the upload tasks for e2e build types (`android/app/build.gradle`); for a release bundle,
  `@sentry/react-native`'s Gradle plugin (`sentry.gradle`, applied from `build.gradle`) runs sentry-cli with
  `android/sentry.properties` if present, else the same variables, and does not skip without them.
- Owner setup: `regroup/docs/operations/environment-and-secrets.md` ("Mobile source maps and debug symbols").
- What JS events may carry: [`platform-libraries.md`](platform-libraries.md#sentry-privacy-s15).
