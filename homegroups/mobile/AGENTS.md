# Homegroups mobile app

The React Native app (TypeScript, RN 0.72, iOS and Android) for Homegroups. It reads Firestore through a models layer, holds state in Redux Toolkit, and calls `../functions` callables. Product-wide rules are in [`../AGENTS.md`](../AGENTS.md).

## Commands

Run from `homegroups/mobile/`.

```bash
npm ci --ignore-scripts && npx patch-package   # JS-only work: skips pod install, still applies patches/
npm test                                       # Jest; one file: npm test -- <path-or-pattern>
npm run lint                                   # ESLint
npm start                                      # Metro
npx react-native run-ios                       # npm run ios pins one simulator UDID; use this locally
npm run android
```

- A full `npm ci` runs `postinstall`: `patch-package`, `react-native-asset`, and `pod install` on macOS.
- Detox (local only, not in CI): copy `e2e/.env.e2e.example` to `e2e/.env.e2e`, then `npm run test:e2e:build` and `npm run test:e2e:test` (iOS, `ios.sim.debug`), or `test:e2e:build:android` and `test:e2e:test:android` (`android.emu.debug`). Configs are under `detox` in `package.json`; specs in `e2e/screens/`.
- Maestro: `maestro test maestro/flows/<flow>.yaml -e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD"`. See `maestro/README.md`.
- Don't use `npm run migrate:members*`: they call `../scripts` npm scripts that no longer exist.

## Layout

- `src/models/`: Firestore data access (`GroupModel`, `UserModel`, ...; barrel `index.ts`).
- `src/store/slices/`: Redux Toolkit slices. Thunks (`createAsyncThunk`) call models.
- `src/screens/<domain>/`: UI by domain (`homegroup/`, `meetings/`, `messages/`, `intergroup/`, ...).
- `src/navigation/`: `AppNavigator` shows `OnboardingScreen` until onboarding is done, then `MainTabNavigator` (which nests `GroupStackNavigator`, `MessagesNavigator`, `ProfileNavigator`). `IntergroupNavigator` mounts only when `SHOW_V4_ENTERPRISE_INTERGROUP` is true. `AuthNavigator` is imported but not mounted.
- `src/config/featureFlags.ts`: feature flags; the V4 enterprise intergroup screens are off.
- `src/types/schema.ts`: Firestore document shapes. `src/types/index.ts`: app-side types.
- `src/components/`, `hooks/`, `services/`, `context/`, `theme/`, `utils/`.
- `e2e/`: Detox suite. `maestro/`: Maestro flows and subflows. `patches/`: patch-package patches.

## Conventions and invariants

- **Firestore goes through models.** New code reads and writes Firestore only in `src/models/`, and slices reach it only through model calls. Some slices (e.g. `groupsSlice`) and many screens still import Firestore directly; don't add more.
- **Callables:** `functions().httpsCallable(name)` calls `us-central1`. If a callable is deployed elsewhere, the call site must name that region; see "Callable regions" in [`../functions/AGENTS.md`](../functions/AGENTS.md).
- **Clipboard:** import only from `@react-native-clipboard/clipboard`.
- **`DirectMessage.sentAt`** is a Unix timestamp (`number`) in `src/types/index.ts`; the Firestore shape `DirectMessageDocument` in `src/types/schema.ts` uses `Timestamp`.
- **Stripe publishable key** comes from `src/hooks/useStripePublishableKey.ts` (the `getStripePublishableKey` callable). Never add a build-time key.

### QR code meeting check-in

- `src/screens/homegroup/MeetingQRCodeScreen.tsx` renders a QR code for today's instance of a meeting: `recoveryconnect://checkin?groupId=G&meetingId=M&date=YYYY-MM-DD`. The `checkInToMeeting` callable records the check-in. The `recoveryconnect://` scheme is a legacy identifier registered natively; don't change it without native and store updates.
- Attendance lives in the top-level `meetingInstances` collection (`meetingId`, `groupId`, `scheduledAt`, `attendees` UID array, denormalized `attendeeCount`). The screen subscribes to today's instance for a live count. Its query needs the composite index (`groupId` ASC, `attendees` CONTAINS, `scheduledAt` DESC) in `../firestore.indexes.json`.
- **Trust model (U-8):** the link is unsigned, so anyone can forge a QR code. `checkInToMeeting` defends by taking the attendee from `request.auth.uid`, requiring membership (`members/{groupId}_{userId}`), and accepting only today's date. A member can still check in without being present: members are trusted within their group. If compliance reporting ever needs proof of attendance, HMAC-sign the payload and verify it in the callable.

### Facility dashboard

`src/screens/intergroup/FacilityDashboardScreen.tsx` calls `getFacilityStats` and `exportFacilityComplianceReport`. It is behind the intergroup flag, so the web page (`../web/src/pages/FacilityDashboardPage.js`) is the live entry point.

## Gotchas

- **RN 0.72 build pins.** `android/build.gradle` sets each module's Java level (17 for `react-native-firebase*`, 11 otherwise), and `package.json` pins exact versions of `react-native-gesture-handler`, `react-native-image-picker`, `react-native-screens`, `react-native-permissions` and `@stripe/stripe-react-native`. Keep both until the app moves past RN 0.76.
- **Debug builds hit different backends.** iOS Debug copies `ios/GoogleService-Info-E2E.plist` over the bundled plist (a build phase), so it talks to `homegroups-e2e`. Android has one `android/app/google-services.json`, so every Android build, debug included, talks to production `recovery-connect-cad4b`.
- Firebase modules are mocked in `jest.setup.js`. A helper file under `__tests__/` that is not a suite must be listed in `jest.config.js` `testPathIgnorePatterns`, or Jest fails it for having no tests.
- `npx tsc --noEmit` and `npm run lint` both report hundreds of existing errors and are not gates. Check only the files you touch.

## E2E (Detox and Maestro)

- Both suites coexist; Detox is not being removed. Maestro flows select by React Native `testID`, so keep `testID`s stable when editing screens.
- Personas (`test-admin@`, `test-unclaimed-member@`, `test-treasurer@`, `test-filler@homegroups-e2e.com`) are seeded into `homegroups-e2e` by `../scripts/seed-e2e.js`. The password comes from `E2E_TEST_PASSWORD` and is never committed.
- CI job `homegroups-maestro-smoke` (PRs only) builds the Android debug APK and runs only `maestro/flows/invite-code-join.yaml` on Maestro Cloud with `continue-on-error: true`. Green proves the build, not the flow, and the APK points at production (above).
- Flow status, personas and the work left before the suite can gate: `maestro/README.md`, `maestro/CI-CLOUD-SETUP.md`.

## Before you finish

- `npm test -- --ci` (CI job `homegroups-mobile`).
- Changed a screen used by a Maestro or Detox flow: check its `testID`s against `maestro/flows/` and `e2e/screens/`.
- Changed a Firestore query: make sure its index is in `../firestore.indexes.json`.

## More detail

- `../docs/technical/architecture.md`: navigator tree, every slice and model. Read before adding a slice or model.
- `../docs/technical/deep-linking.md`: deep links and universal links.
- `../docs/technical/push-notifications.md`: FCM setup.
- `docs/e2e/RUNNING-E2E-AND-MANUAL-STEPS.md`: running E2E locally and the manual steps.
- `.claude/rules/react.md` (repo root): React and React Native guidance for `*.tsx`.
