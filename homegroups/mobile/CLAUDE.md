# Mobile App

This directory contains the React Native (TypeScript) mobile app for Homegroups (iOS + Android). Loaded by Claude Code automatically when working inside `mobile/`. See `../CLAUDE.md` for project-wide rules.

## Commands

```bash
npm ci --ignore-scripts && npx patch-package  # JS-only install (Jest, ESLint, tsc); postinstall runs pod install on macOS
npm test                              # Run Jest unit tests
npm test -- --testPathPattern=<name>  # Run a single test file
npx tsc --noEmit                      # Typecheck; CI gate, must stay at 0 errors
npm run lint:ratchet                  # Lint ratchet over src; CI gate (see below)
npm run lint                          # ESLint, whole package (reports pre-existing problems)
npm run e2e:guard -- <ios|android>    # Before any Maestro or signed-in run: Debug must point at homegroups-e2e
npm start                             # Metro
npm run ios                           # NOTE: script pins a simulator UDID; use npx react-native run-ios locally
npm run android                       # Run on Android emulator
```

CI (`homegroups-mobile` job in `.github/workflows/ci.yml`) runs the JS-only install, `tsc --noEmit`, the lint ratchet and `npm test -- --ci`. The ratchet pins the pre-existing lint problems in `src` per file and rule in `scripts/eslint-baseline.json` and fails when a file gains one. After fixing lint problems, run `npm run lint:ratchet -- --update` and commit the smaller baseline. Never regenerate it to admit a new problem without saying why in the PR.

E2E tests use Detox (not run in CI; config left as is):

- iOS: `npm run test:e2e:build` then `npm run test:e2e:test`
- Android: `npm run test:e2e:build:android` then `npm run test:e2e:test:android`

Firebase modules are mocked in `jest.setup.js`. Maestro flows: `maestro/flows/`. The Android CI job `homegroups-maestro-smoke` validates the Gradle wrapper, builds the debug APK on JDK 17 and runs `invite-code-join.yaml` with `continue-on-error: true`, so it goes red only on a build failure; see `maestro/CI-CLOUD-SETUP.md`. Debug builds use the `homegroups-e2e` Firebase project (`android/app/src/debug/google-services.json`, and the iOS Debug "Configure Firebase Environment (E2E)" phase); Release stays on `recovery-connect-cad4b`. Import the clipboard only from `@react-native-clipboard/clipboard`.

## Platform

React Native 0.88.2 and React 19.3, upgraded from 0.72.9 in December 2026. Decisions, deviations and open items: `docs/upgrade/react-native-0.88-upgrade.md`.

- **New Architecture (Fabric, TurboModules) and Hermes on both platforms.** There is no JSC and no old-architecture fallback.
- **TypeScript ^6 on the strict React Native API.** Import from `react-native`, never `react-native/Libraries/...`.
- **Android:** Kotlin host (`MainApplication.kt`, `MainActivity.kt`), Gradle 9.4.1, compileSdk 37, targetSdk 36, minSdk 24, JDK 17, edge-to-edge on, no Flipper. `POST_NOTIFICATIONS` must stay declared (pinned by `scripts/android-manifest.test.js`).
- **iOS:** `RCTReactNativeFactory` host with a UIScene `SceneDelegate`, both in `AppDelegate.mm`. Keep that file Objective-C++ and keep its name: the pre-commit secret allowlist names it for the Maps key. One deployment target, 16.6, for the Podfile and every build configuration. Static frameworks (`use_frameworks! :linkage => :static`, `$RNFirebaseAsStaticFramework`, `$RNFirebaseDisableSPM`, `$StripeDisableSPM`). Every permission handler in the Podfile needs its `NS*UsageDescription` (pinned by `scripts/ios-purpose-strings.test.js`).
- **RNFirebase 26.4.1, modular API only in app code:** `getFirestore()`, `doc`, `getDoc`, `setDoc`, `query`, `onSnapshot`, `getAuth()`, `httpsCallable(getFunctions(), name)`, `getMessaging()`, `getCrashlytics()`. Never write `firestore()`, `auth().currentUser`, `functions().httpsCallable(...)` or calls on namespaced instances. Snapshot `exists()` is a method, never a property (pinned by `src/__tests__/exists-calls.test.ts`). Firestore settings are applied once, in `src/services/firebase/config.ts`. Only the Jest mock layer (`__mocks__/firebase-modular/namespaced-*.js`) still serves the namespaced shape. Don't move to RNFirebase 27: it needs SPM and dynamic frameworks.
- **`@stripe/stripe-react-native` is pinned at exactly 0.83.0.** 0.84's iOS SDK is SPM-only and needs dynamic frameworks, which conflicts with RNFirebase's static frameworks. Move Stripe and RNFirebase 27 together, never one alone.
- **Firebase op-log suites** (`*.oplog.test.ts`, harness in `__mocks__/firebase-modular/`) pin the Firestore and callable operations of each surface. When refactoring a call site, the recorded log must stay byte-identical.
- **Icons:** `@react-native-vector-icons/material-design-icons` and `@react-native-vector-icons/ionicons` 14. An unknown glyph name renders blank, so `src/components/__tests__/iconNames.test.ts` checks every literal.
- **FastImage 10:** use `objectFit`, never `resizeMode`, which FastImage 10 ignores silently (`fastImageFit.test.tsx`).

## Architecture

Three layers under `src/`:

- **Models** (`src/models/`, 15 models): Firestore data-access layer (`GroupModel`, `UserModel`, etc.). All direct Firestore reads/writes go through here.
- **Store slices** (`src/store/slices/`, 26 slices): Redux Toolkit slices with entity adapters. Slices call models via `createAsyncThunk` — never call Firestore directly from a slice. **Known drift:** ~12 slices and ~30 screens currently bypass this and call Firestore directly (tracked in the 2026-07-07 codebase review); treat this as the target pattern for new code, not a universally-enforced invariant yet.
- **Screens** (`src/screens/`): UI organized by domain (`auth/`, `homegroup/`, `intergroup/`, `meetings/`, `messages/`, `moderation/`, `onboarding/`, `profile/`, `sponsorship/`, `subscription/`, `announcements/`, `admin/`).

Other directories: `navigation/`, `types/` (`schema.ts` = Firestore doc shapes), `theme/`, `utils/`.

### Navigation

React Navigation with nested navigators: `AppNavigator` → `AuthNavigator` or `MainTabNavigator` → `GroupStackNavigator`, `MessagesNavigator`, `ProfileNavigator`, `IntergroupNavigator` (files in `src/navigation/`).

## Domain Rules

### DirectMessage type

The `sentAt` field is a Unix timestamp (`number`), not a `Date` or Firestore `Timestamp`. Defined in `src/types/index.ts` (`DirectMessage`); the Firestore doc types in `src/types/schema.ts` (`DirectMessageDocument`) use `Timestamp`.

`users/{uid}` is readable only by its owner. Another member's name, photo and DM consent come from the `getMessagingProfiles` callable (`src/models/messagingProfiles.ts`), which returns them only for people who share a group with the caller; `checkCanMessage` and the inbox use it. Don't read another user's `users` doc from the app.

### QR Code Meeting Check-In

- `src/screens/homegroup/MeetingQRCodeScreen.tsx` generates a deep link URL for a specific meeting on the current day and renders it as a QR code for secretaries to share.
- Deep link format: `recoveryconnect://checkin?groupId=G&meetingId=M&date=YYYY-MM-DD`. The `checkInToMeeting` callable processes the actual check-in. (The `recoveryconnect://` URL scheme is a legacy identifier tied to native iOS/Android registration and `org.recoveryconnect`; the canonical product name is **Homegroups**. Don't change the scheme without updating native config and store listings.)
- Attendance lives in the top-level Firestore collection `meetingInstances`. Key fields: `meetingId` (string), `groupId` (string), `scheduledAt` (Timestamp), `attendees` (array of UIDs), `attendeeCount` (number, denormalized).
- The screen subscribes to today's `meetingInstances` doc and renders a live attendee count from the snapshot.
- Required composite index on `meetingInstances`: (`groupId ASC`, `attendees CONTAINS`, `scheduledAt DESC`) — defined in `../firestore.indexes.json`.

**Trust model (U-8):** the deep link is **unsigned** — anyone can forge a QR code. `checkInToMeeting` defends by requiring auth (the attendee is `request.auth.uid`, not the QR payload), membership of `groupId` (`members/{groupId}_{userId}`), and today's date only. A group member can still self-check-in without being present; the policy is "members are trusted within their group." If compliance reporting needs proof of attendance, HMAC-sign the QR payload and verify in the callable.

### Facility Dashboard (mobile entry)

`src/screens/intergroup/FacilityDashboardScreen.tsx` is the mobile entry point. Calls the `getFacilityEngagementMetrics`, `getFacilityStats`, and `exportFacilityComplianceReport` callables (see `../functions/CLAUDE.md`).

## Skills

Use the root skill `homegroups-run-mobile` to launch the simulator and take screenshots.
