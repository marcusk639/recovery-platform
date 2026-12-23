# Regroup mobile app

React Native 0.88 (React 19, New Architecture, Hermes) app for iOS and Android, on Firebase (Firestore, Auth,
Functions, Messaging, Storage) in project `phoenix-cleanhouse`. The backend is `../functions/`; the rules and indexes
are in `firebase/` (own [`firebase/AGENTS.md`](firebase/AGENTS.md)); `../portal/` bundles this package's `src/`.

The internal codename `rats` (`app.json` `name`/`displayName`, the iOS target, `com.rats.dev`) stays for App Store,
Play and Firebase continuity: don't rename it without coordinating native and store config.

## Commands

```bash
npm ci --ignore-scripts && npx patch-package   # JS-only install (Jest, ESLint, rules, integration)
npm ci                                         # full install: postinstall runs patch-package and pod-install

npm test                                 # unit tests (also scripts/*.test.js and maestro/scripts tests)
npx jest path/to/file.test.tsx           # single file
npm run lint                             # ESLint
npm run typecheck:ratchet                # tsc vs .typecheck-baseline; after fixing errors: node scripts/typecheck-ratchet.js --update
npm run ios                              # iPhone 14 Pro simulator (needs pods: npm run pod:install)
npm run android
npm start -- --reset-cache               # Metro; reset after changing E2E_VARIANT or a bundled key
npm run check:env                        # bundled env present (STRIPE_PUBLISHABLE_KEY a pk_ key, no E2E_VARIANT)
npm run check:env:release                # + pk_live_, GOOGLE_MAPS_API_KEY, Sentry upload config; run before a store build
npm run maestro:smoke:ios                # Maestro smoke; needs E2E_TEST_PASSWORD and the E2EEmulator build
npm run deploy:rules:dry / deploy:rules / deploy:indexes   # PRODUCTION; see firebase/AGENTS.md
```

## Emulator-backed suites

Run both through `emulators:exec` so the emulators are guaranteed. CI runs each on every PR with exactly these
commands (`.github/workflows/ci.yml` jobs `regroup-mobile-rules` and `regroup-mobile-integration`):

```bash
# Security rules: needs firestore, storage AND auth (storage suites fail on grpc errors without them).
cd firebase && firebase emulators:exec --only firestore,storage,auth --project demo-test "cd .. && npm run test:rules"

# Integration (src/integration, *.integration.test.ts): needs firestore + auth.
cd firebase && firebase emulators:exec --only firestore,auth --project demo-test "cd .. && npx jest --config jest.config.integration.js --runInBand --no-coverage --forceExit --ci"
```

- Unit tests alias `firebase-setup` to `__mocks__/firebase-setup.ts` (`jest.config.js`); integration tests alias it
  to `src/integration/rnfb-to-web.ts`, the Firebase JS SDK on the emulators, and seed through the Admin SDK in
  `src/integration/firebase-admin-setup.ts`. Getting the alias wrong makes every integration test fail on reads.
- Emulator hosts must be `127.0.0.1`, not `localhost` (`src/integration/emulator-env.ts` checks them).

## Layout

- `src/`: `screens/`, `components/` (shared ones use the `rats-` prefix), `navigation/`, `state/` (Redux Toolkit
  slices, `selectors/`, React Query `queries/`), `services/` (Firestore and callable access), `context/`, `entities/`,
  `config/` (Firebase, Sentry, env), `util/`, `integration/` (emulator suites).
- `firebase-setup.ts`: the modular Firebase instances (`firestore`, `auth`, `functions`, `storage`, `messaging`).
- `firebase/`: rules, indexes, tests. `maestro/`: e2e flows. `scripts/`: release guard, env checks, typecheck
  ratchet, live migrations. `patches/`: patch-package patches. `fastlane/`: store metadata lanes.

## Conventions and invariants

- **Errors:** report with `logException(error, label)` from `src/util/logging.ts`; Sentry is the only error sink
  (Crashlytics is gone). Never `console.error` or `console.log` in production code. Debug logging goes through
  `src/util/simple-debug-logger.ts` (`__DEV__`-guarded); don't bring back `debug-logger.ts`, which persisted full
  user objects to device storage.
- **Sentry labels:** a `logException` label is a short fixed string, never a person's details.
  `src/util/__tests__/logExceptionLabels.test.ts` keys its `ALLOWLIST` of allowed interpolations by `file#function`:
  moving or renaming such a call site means moving its key too. A new Sentry tag must be added to `MOBILE_TAG_KEYS`
  (`src/config/sentryPrivacy.ts`), or it is dropped.
- **Scrubber:** `src/config/sentryScrub.ts` is one of four identical copies (with `../functions/src/util/sentry/scrub.ts`,
  `../web/functions/src/sentryScrub.ts`, `../web/src/app/sentry/scrub.ts`), all tested from
  `../functions/src/__tests__/util/sentryScrub.test.ts`. Change all four together.
- **Imports:** no `@/` alias in source (Jest only); use relative paths.
- **Firebase:** modular API only. `auth.currentUser`, not `auth().currentUser`: `auth` is the instance exported by
  `firebase-setup.ts`.
- **Push targets:** `src/services/notifications/notificationTap.ts`'s screen list must equal the server's `PushScreen`
  (`../functions/src/util/pushTarget.ts`).
- **App version:** bump `src/config/appVersion.ts` with every release, together with `ios/rats/Info.plist`,
  `MARKETING_VERSION` and Android `versionName`; `scripts/app-version.test.js` fails while they differ. The server's
  minimum-version gate compares against it.
- **E2E builds:** e2e runs on Maestro only (Detox is retired), against the `e2eEmulator` / `e2eStaging` Android build
  types and `E2EEmulator` / `E2EStaging` iOS configurations. Never put `E2E_VARIANT` in `.env` (`babel.config.js`
  refuses it); the e2e bundle tasks set it. Every flow starts with `maestro/subflows/guard-e2e-app.yaml`
  (`maestro/scripts/__tests__/flows-guarded.test.js` enforces it); never run flows with `APP_ID` set to a production id
  (`com.rats.dev`, `com.regroup.app`).
- **Release guard** (`scripts/release-guard.js`): Android `release` builds and every iOS configuration other than
  Debug and `E2E*` fail unless the Firebase config is `phoenix-cleanhouse`, `STRIPE_PUBLISHABLE_KEY` is `pk_live_…`
  and `E2E_VARIANT` is unset. E2e builds refuse a `pk_live_` key, so export the live key for the store build rather
  than leaving it in `.env`.

## Gotchas

- `npm install`/`npm ci` without `--ignore-scripts` runs `pod-install`, which fails on Linux. With `--ignore-scripts`,
  `npx patch-package` is required: `patches/react-native-modal+13.0.2.patch` is load-bearing and its tests fail without it.
- Changing a bundled value (`STRIPE_PUBLISHABLE_KEY`, `RATS_WEB_URL`, `GOOGLE_MAPS_API_KEY`) or `E2E_VARIANT` needs
  Metro restarted with `--reset-cache`; Gradle re-bundles on its own.
- An Android release build fails without the `MYAPP_UPLOAD_*` Gradle signing properties; `e2eStaging` (and any
  all-variants task like `./gradlew assemble`) fails without `~/.config/regroup-e2e/google-services.e2e-staging.json`.
- Dev and e2e builds don't report to Sentry (dev builds use production Firebase); check a Sentry change with a
  release build.

## Before you finish

- `npm run typecheck:ratchet`, `npm test`, `npm run lint` (CI job `regroup-mobile` runs the first two after the JS-only
  install).
- Rules or a rules-dependent service changed: the rules suite above. A service touching Firestore: the integration suite.
- Anything under `src/` changed: the portal bundles it, and its CI job doesn't block the PR, so run
  `cd ../portal && npm ci && npm run typecheck && npx vitest run && npm run build -- --production` (a new export the
  phone imports can break the portal build without failing any mobile check). The pre-push hook runs the portal's
  `npm test` when `regroup/mobile/src` changes.
- New or changed Maestro flow: update its row in `docs/e2e/coverage-matrix.md`; `node scripts/coverage-matrix-check.js`.

## Safety

- Dev (`npm run ios`, Debug) builds talk to production `phoenix-cleanhouse`. Only the E2EEmulator build reaches the
  emulators; never point e2e at production.
- `scripts/migrate-admin.ts` and `scripts/migrate-full.ts` write with the Admin SDK and bypass the rules; they need
  `--project=<id>` and a typed confirmation on production (`scripts/migrationTarget.ts`). Live runs need owner approval.
- Never commit `E2E_TEST_PASSWORD` (`e2e/SECURITY-test-credentials.md`), `scripts/service-key.json`,
  `fastlane/google-play-key.json` or `sentry.properties` (all gitignored).

## More detail

- [`docs/build/release-and-e2e-builds.md`](docs/build/release-and-e2e-builds.md): e2e build types, release guard,
  env checks, fastlane, signing, Sentry uploads. Read before building a store or e2e build.
- [`docs/build/platform-libraries.md`](docs/build/platform-libraries.md): libraries, notifications and taps, push
  tokens, Sentry privacy. Read before touching notifications, push tokens or error reporting.
- [`maestro/README.md`](maestro/README.md): building, seeding and running the Maestro flows; the payment suite.
- [`docs/build/react-native-0.88-upgrade.md`](docs/build/react-native-0.88-upgrade.md): upgrade decisions and evidence.
- `.claude/rules/` (plain markdown): [`architecture.md`](.claude/rules/architecture.md) (provider tree, state,
  navigation, entities), [`firebase.md`](.claude/rules/firebase.md) (collection refs, timestamps, transactions, React
  Query, rules), [`testing.md`](.claude/rules/testing.md) (Jest, mocks, integration, Maestro),
  [`conventions.md`](.claude/rules/conventions.md) (commits, components, selectors, legacy gotchas).
- Repo-root `.claude/rules/regroup-callable-contracts.md` (callables the app calls), `regroup-firestore-gotchas.md`
  (push targets, push-token claim), `regroup-house-roles-invitations.md` (claims refresh).
- Owner setup of env vars and Sentry: `../docs/operations/environment-and-secrets.md` ("Mobile app", "Sentry").
