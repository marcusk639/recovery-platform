# React Native 0.88 upgrade: decision record

Upgrade of `homegroups/mobile` from React Native 0.72.9 to 0.88.2. Plan:
[`../superpowers/plans/2026-12-07-react-native-0.88-upgrade.md`](../superpowers/plans/2026-12-07-react-native-0.88-upgrade.md).
Regroup's record of the same upgrade, cited as **RG-DR:line**: `regroup/mobile/docs/build/react-native-0.88-upgrade.md`.
This record lives in `docs/upgrade/`, not the plan's `docs/build/`, because `homegroups/mobile/.gitignore` ignores every
`build/` directory (Task 1 ruling).

## Contents

1. [Summary](#1-summary)
2. [Baseline before the upgrade](#2-baseline-before-the-upgrade)
3. [How behaviour is pinned](#3-how-behaviour-is-pinned)
4. [Versions](#4-versions)
5. [Deviations from the plan, by task](#5-deviations-from-the-plan-by-task)
6. [Fixes](#6-fixes)
7. [Pre-existing defects found (owner list)](#7-pre-existing-defects-found-owner-list)
8. [Layout audit (Task 10)](#8-layout-audit-task-10)
9. [Verification](#9-verification)
10. [Risks](#10-risks)
11. [Rollback](#11-rollback)
12. [Follow-ups](#12-follow-ups)

## 1. Summary

`homegroups/mobile` moves from React Native 0.72.9 to **0.88.2**: React 19.3, the New Architecture (Fabric and
TurboModules) and Hermes on both platforms, Android targetSdk 36. User-visible behaviour is meant to be unchanged.
Branch `chore/homegroups-mobile-rn-088` (draft PR #385), from `main` at `b29c3c23`, merged as one squash commit.

- **Platform.** Android: Kotlin host, Gradle 9.4.1, compileSdk 37 / targetSdk 36 / minSdk 24, JDK 17, edge-to-edge,
  no Flipper, `POST_NOTIFICATIONS` declared. iOS: `RCTReactNativeFactory` host with a UIScene `SceneDelegate`
  (Objective-C++), deployment target 16.6 everywhere, static frameworks, privacy manifest.
- **Firebase.** RNFirebase 21.13 → 25.1.0 (both APIs) → **26.4.1**. Every app call site is on the modular API,
  rewritten group by group behind operation-log suites that stayed byte-identical (§3). `.exists` is a method (§6).
- **Replaced or removed.** Per-family vector icons 14; `@react-native-documents/picker` instead of
  `react-native-document-picker`; html-to-pdf 1.3.0; FastImage 10; React Navigation 7. Facebook sign-in
  (`react-native-fbsdk-next`) removed by owner decision; `react-native-calendars`, `three`, the Node `stripe` SDK and
  `text-encoding` removed as unused.
- **Held back, with reasons.** `@stripe/stripe-react-native` **0.83.0**, not 0.84: 0.84's iOS SDK is SPM-only and needs
  dynamic frameworks, which conflicts with RNFirebase's static frameworks (RG-DR:1090). AsyncStorage 2.2.0, not 3.x
  (its Android module needs a KSP version that does not exist for Kotlin 2.2.21; Task 3).
- **New CI gates** (Task 11): `tsc --noEmit` at 0 errors and an ESLint ratchet in the `homegroups-mobile` job.

## 2. Baseline before the upgrade

Measured 2026-12-07 at `d4611f20` (RN 0.72.9).

| Check              | Result                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit` | 0 errors                                                                                            |
| `npx jest --ci`    | 27 suites, 145 tests, all passing                                                                   |
| Install            | `npm ci --ignore-scripts && npx patch-package` (1 warning: the datetimepicker 7.6.2 patch on 7.7.0) |

| Pattern (`src/`, tests excluded)           | Count                                                            | Why it matters                                                    |
| ------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| Files importing RNFirebase, all namespaced | models 15, store/slices 21, screens 62, components 8, services 5 | Task 7 moves every one to the modular API                         |
| `.exists` read as a property               | 97 reads in 30 files, 0 calls                                    | A method since RNFB 22: the property is always truthy (RG-DR:655) |
| `KeyboardAvoidingView`                     | 23 files                                                         | Task 10 keyboard audit                                            |
| RN `<Modal>`                               | 43 files                                                         | Edge-to-edge insets inside Android modals                         |
| `width: '100%'`                            | 42 occurrences                                                   | Collapsed cards under the new layout engine                       |
| Negative `zIndex`                          | 2                                                                | Drawn behind the screen under Fabric                              |
| `react-native-vector-icons` imports        | 116 files                                                        | Task 4                                                            |
| `@react-navigation/stack` imports          | 92 files                                                         | v7 JS stack needs gesture-handler at the root                     |

## 3. How behaviour is pinned

- **Firebase operation log.** The harness is copied unchanged from Regroup (`__mocks__/firebase-modular/`). Both API
  shapes write the same normalized log, so a suite written against the namespaced code must pass byte-for-byte after
  the modular rewrite. Suites opt in per file. Each Task 7 group committed its suites first, then the rewrite; every
  later commit was checked with an empty `git diff` of all earlier suites against their reference commits (`8b7f12dc`,
  `81504384`, `16321804`, `ddd47124`, `0a710e60`, `6ad1cd40`, `0e718810`).
- **Independent money reviews** (as RG-DR:781): 7a money, 7b membership/authorization and 7d referral credits were each
  re-derived against the RNFirebase 25.1.0 source by a read-only reviewer, with scratch-copy mutants (7a 24/26 killed,
  7b 28/29, 7d 8 plus 14/14 by the implementer). All confirmed no runtime behaviour change.
- **Static tests** for the silent failures in the plan's Review Focus: `src/__tests__/exists-calls.test.ts`,
  `scripts/android-manifest.test.js`, `src/components/__tests__/iconNames.test.ts`, `scripts/babel-config.test.js`,
  `src/components/chat/__tests__/fastImageFit.test.tsx`, `scripts/ios-purpose-strings.test.js`.
- **Production guard.** `npm run e2e:guard -- <ios|android>` exits 0 only when that platform's Debug config is
  `homegroups-e2e` and Release is still `recovery-connect-cad4b` (Task 8). Tasks 10 and 12 run it before every run.

## 4. Versions

| Area                                                                                                     | Before                                     | After                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `react-native` / `react` / `react-test-renderer`                                                         | 0.72.9 / 18.2.0 / 18.2.0                   | 0.88.2 / 19.3.0 / 19.3.0                                                                                                                                                   |
| `@react-native/*` (babel-preset, eslint-config, jest-preset, metro-config, typescript-config)            | 0.72 (some absent)                         | 0.88.2                                                                                                                                                                     |
| `@react-native-community/cli` (+ platform-android, platform-ios)                                         | —                                          | 20.2.0                                                                                                                                                                     |
| TypeScript / `engines.node`                                                                              | 5.4.5 / >=20                               | ^6.0.3 / >=22.13                                                                                                                                                           |
| `@react-native-firebase/*` (app, auth, firestore, functions, storage, messaging, crashlytics, analytics) | ^21.13.0                                   | 26.4.1                                                                                                                                                                     |
| `@stripe/stripe-react-native`                                                                            | 0.44.0                                     | 0.83.0 (exact pin)                                                                                                                                                         |
| `@react-navigation/native` / `stack` / `native-stack` / `bottom-tabs`                                    | 6.x                                        | 7.5.3 / 7.12.3 / 7.21.0 / 7.21.0                                                                                                                                           |
| `react-native-screens` / `safe-area-context` / `gesture-handler`                                         | 3.35.0 / 4.8.2 / 2.17.1                    | 4.30.1 / 5.11.0 / 3.4.0                                                                                                                                                    |
| `react-native-svg` / `webview` / `maps`                                                                  | 14.1 / 13.16 / 1.10                        | 15.16.0 / 14.0.1 / 1.29.11                                                                                                                                                 |
| `react-native-permissions` / `image-picker`                                                              | 5.4.4 / 7.1.3                              | 5.6.3 / 8.3.0                                                                                                                                                              |
| `react-native-fast-image`                                                                                | 8.6.3                                      | 10.11.0                                                                                                                                                                    |
| Vector icons                                                                                             | `react-native-vector-icons` 10             | `@react-native-vector-icons/material-design-icons` and `/ionicons` 14.0.0                                                                                                  |
| Document picker                                                                                          | `react-native-document-picker` 9.3.1       | `@react-native-documents/picker` 12.0.3                                                                                                                                    |
| `react-native-html-to-pdf`                                                                               | 0.12                                       | 1.3.0                                                                                                                                                                      |
| `@react-native-community/datetimepicker` / `react-native-modal-datetime-picker`                          | 7.6.2 / 18.0.0                             | 9.2.2 / 18.0.0 (kept)                                                                                                                                                      |
| `@react-native-async-storage/async-storage`                                                              | 2.2.0                                      | 2.2.0 (kept; Task 3)                                                                                                                                                       |
| `@react-native-google-signin/google-signin` / Apple authentication                                       | 13.2 / 2.4                                 | 17.0.0 / 2.5.1                                                                                                                                                             |
| netinfo / slider / clipboard / picker / get-random-values                                                | 11.4 / 4.5 / 1.16 / 2.11.0 / 1.11          | 12.0.1 / 5.2.2 / 1.17.2 / 2.11.4 / 2.1.0                                                                                                                                   |
| `victory-native` / `react-redux` / `react-native-dotenv`                                                 | 36.9 / 9.2 / 3.4                           | 37.3.7 / 9.3.1 / 5.0.0                                                                                                                                                     |
| Android                                                                                                  | RN 0.72 template, Java 11/17 per module    | Gradle 9.4.1, AGP from the RN Gradle plugin, Kotlin 2.2.21, compileSdk 37, targetSdk 36, minSdk 24, buildTools 37.0.0, NDK 27.1.12297006, JDK 17                           |
| iOS                                                                                                      | Deployment targets 16.6 / 15.6 / 12.4, JSC | 16.6 everywhere, Hermes, CocoaPods 1.15.2, SDWebImage 5.21.7, Stripe iOS 26.15.0 (pods from Task 9; Task 7e's pod install sets the Firebase iOS SDK for RNFirebase 26.4.1) |

## 5. Deviations from the plan, by task

Each line is a ruling from the run ledger, condensed: what, why, and the cost if wrong where it is not "none".

- **Setup:** started before the readiness security PR that the plan orders first. That PR touches only rules and
  functions, so no files overlap. Cost if wrong: a rebase.
- **Task 1:** record in `docs/upgrade/` (gitignored `build/`). GroupDonationScreen's donation op-log written in Task 2's
  donation test instead of a screen suite. GroupModel has no join/leave, so MemberModel's suite plus addMember's
  refusal cover it. Inventory uses measured counts (42 and 92, not 30 and 93).
- **Task 2:** `@react-navigation/native` 7.5.3, not 7.5.1 (stack 7.12.3's peer). FastImage defaults in
  `src/config/fastImageDefaults.ts`, tested by reading App.tsx's source (App is mapped to a stub in Jest).
  `createPaymentMethod` pinned by tsc plus Task 12's create-group run. StatusBar `backgroundColor` removed at 7 sites
  (no longer typed; no effect under edge-to-edge); Android status bars become transparent over white (Task 10).
  Project `.prettierrc.js` kept. google-signin 17's runtime result shape is untested until Task 12. AsyncStorage 3.1.1
  (reversed in Task 3).
- **Task 3:** AsyncStorage back to 2.2.0 (3.1.1 picks KSP 2.1.0 for Kotlin 2.2.21 and configuration fails); this also
  removes the v2→v3 on-device data risk. Document picker replacement pulled forward from Task 5 (9.3.1 doesn't compile
  on 0.88), behind `src/utils/pickLocalFile.ts`. Debug manifest kept (it also carries cleartext for Metro). App-level
  `firebase-bom` platform dropped. Template `rn_edit_text_material.xml` tweak skipped (cosmetic). Gradle 9.4.1 wrapper
  copied from Regroup (same jar its CI validates).
- **Task 4:** four icon names that were already invalid on v10 replaced with the nearest glyph in the same family
  (§6). 18 dynamic `name` sites cast at the render site, every possible value checked, all 20 sites pinned by
  `iconNames.test.ts`; cost if wrong: a new bad value in a reviewed data table passes. `react-native-asset` and the
  link manifests removed (v14 packages ship their fonts).
- **Task 5:** picker already done in Task 3. Date pickers kept (one deduped datetimepicker 9.2.2, no peer conflict).
  html-to-pdf `convert` → `generatePDF` at 8 sites, one pinned by a test; the other 7 rely on tsc and the Task 12 PDF
  export check.
- **Task 6:** routing the global mocks through the namespaced adapter deferred to Task 7 (nothing modular yet).
  Snapshot fixtures moved from `exists: bool` to `exists: () => bool` in 8 test files and `jest.setup.js` (fixtures
  only).
- **Task 7, execution:** one agent per group, 7a and 7b in sequence; then 7c-1, 7c-2, 7d and Task 9 in parallel
  lanes, cherry-picked; mock ownership split by lane. Money-adjacent referral code got the same independent review as
  7a.
- **Task 7a (money):** groupsSlice, GroupOverviewScreen (Stripe account link, chat unread listener) and
  IntergroupDashboardScreen converted whole; treasury slices and screens counted as treasury; unused imports deleted;
  `GroupModel.completeDonation` left for 7b; SubscriptionUpgradeScreen's analytics moved here; `applyReferralCode` and
  auth-only sites rely on tsc and existing suites; modular `DocumentSnapshot` types; adapter routing for auth,
  firestore and functions only; 7 suites' package mocks wrapped (fixtures only); shadowing `doc`/`query` locals
  renamed (tsc caught one real shadow bug in TreasurerHandoffScreen, fixed and pinned).
- **Task 7b (membership and roles):** GroupModel (including `completeDonation`) and ReportModel converted whole;
  activityTracker in 7b; roles/positions and member-list screens assigned to 7b; `searchGroupsByLocation` keeps its
  explicit `us-central1` region; an in-function `require` of functions became a static import (a package load failure
  now fails at import); unused imports removed; currentUser-only files and `createFromMeeting`'s call order checked by
  call, not by log.
- **Task 7c-1 (content) and 7c-2 (governance, sponsorship, reports):** motions/votes/bylaws/minutes op-logged as screen
  suites; `collectionGroup` reads pinned by results (the log doesn't record query type); dead `SponsorModel` converted
  anyway; imports aliased where they clash (`limit as queryLimit`); 26 non-Prettier files edited hunk-only;
  StepTrackerScreen's test presses the host `RCTSwitch` (the 0.88 Switch composite isn't findable by the renderer).
- **Task 7d (auth, profile, notifications, UI):** `updateProfile`/`getIdToken`/`getIdTokenResult` stay User instance
  calls (modular `updateProfile` sends both fields and native treats a present null as clear); sign-in results
  normalized keeping both branches' truthiness; messaging/crashlytics adapters in `namespaced-services.js`; photo-upload
  storage calls rely on tsc and review.
- **Task 7d-2 (added):** the plan's grep missed namespaced instances exported by `src/services/firebase/config.ts`
  (MeetingModel, LocationPicker, GroupEditDetailsScreen called through them). `config.ts` now applies Firestore
  settings with `initializeFirestore(getApp(), …)` at load and exports nothing; the 7e grep gained the instance-call
  pattern.
- **Task 7e:** RNFirebase 26.4.1 bump, pod reinstall and rebuilds run in the upgrade worktree in parallel with Task 11.
- **Task 8:** run in its own worktree and cherry-picked. Stopped at Step 2 until the owner registered the
  `homegroups-e2e` Android app; then the debug `google-services.json` landed. The guard takes `--root` for fixture
  tests, compares project ids only, requires the iOS Release plist to stay production, and matches the E2E phase by
  name, not by its Debug-only condition (flagged for final review: a weakened script body still passes). One
  `assembleDebug` ran on JDK 21 (only a JSON resource changed).
- **Task 9 (iOS):** SceneDelegate inside `AppDelegate.mm` (Google Sign-In, `RCTLinkingManager` and universal links moved
  into the scene, cold start included; see §10); `pod 'react-native-maps/Google'` replaces `react-native-google-maps`;
  `main.m` kept; FirebaseMessaging privacy-manifest exclusion, `ONLY_ACTIVE_ARCH` and `-ld_classic` dropped;
  `UIRequiredDeviceCapabilities` removed, `RCTNewArchEnabled` added; bundle phase and `PrivacyInfo.xcprivacy` are the
  template's; CocoaPods 1.15.2 via bundler; `post_install` sets every pod to 16.6 (Xcode 27 rejects < 15.0);
  `FOLLY_CFG_NO_COROUTINES=1` and `FOLLY_HAVE_CLOCK_GETTIME=1` project flags.
- **Task 11 (CI and docs):** lint gate is a ratchet, not `eslint src --max-warnings=0`: `src` has 356 pre-existing
  errors and 347 warnings, and fixing them is out of scope. The ratchet counts per file and rule (a bare total lets a
  fix in one file pay for a new problem in another) and counts warnings too, which stays closest to the plan's
  `--max-warnings=0`. CI calls `node scripts/eslint-ratchet.js` directly (`package.json` was frozen while Task 7e
  changed it); the `lint:ratchet` npm script runs the same file and was added after 7e. The job's display name is unchanged so
  any required status check keeps matching. No push yet (owner approves pushes).

## 6. Fixes

| Fix                                                                                                                                                                                                                                                                                                | Where         | RG-DR                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------------------------------------------- |
| `.exists` property → `.exists()` (98 calls, 30 files); pinned by an AST scan                                                                                                                                                                                                                       | Task 6        | RG-DR:655                                          |
| `POST_NOTIFICATIONS` declared (Android 13+ never showed the prompt)                                                                                                                                                                                                                                | Task 3        | RG-DR:466                                          |
| AGP 9 `buildConfig` opt-in through `finalizeDsl` in the root `build.gradle`                                                                                                                                                                                                                        | Task 3        | RG-DR:452                                          |
| Document picker on `@react-native-documents/picker` with `keepLocalCopy`                                                                                                                                                                                                                           | Task 3        | RG-DR:549, Task 8 pull-forward precedent RG-DR:618 |
| html-to-pdf 1.3.0 `generatePDF` at 8 call sites                                                                                                                                                                                                                                                    | Task 5        | RG-DR:564                                          |
| Stripe RN 0.83.0 (native `stripeVersion` and explicit pods removed)                                                                                                                                                                                                                                | Tasks 2, 3, 9 | RG-DR:1090                                         |
| FastImage 10: `resizeMode` → `objectFit="contain"` at 4 sites; Android fade off                                                                                                                                                                                                                    | Task 2        | — (Homegroups only)                                |
| Babel env plugin kept on `react-native-dotenv` 5 so the Stripe key is still inlined from `.env`                                                                                                                                                                                                    | Task 2        | — (Regroup uses a different plugin)                |
| Gesture-handler at the root (`index.js` import, `GestureHandlerRootView`) for the v7 JS stack                                                                                                                                                                                                      | Task 2        | —                                                  |
| Four icon names invalid since v10 (rendered blank): `phone-multiple`→`phone`, `chart-line`→`trending-up`, `book-heart-outline`→`book-outline`, `chevron-right`→`chevron-forward`                                                                                                                   | Task 4        | —                                                  |
| Namespaced test mocks served to modular code through `namespaced-adapter.js`                                                                                                                                                                                                                       | Task 7        | RG-DR:682                                          |
| One deployment target, 16.6, for the Podfile, every pod and every configuration                                                                                                                                                                                                                    | Task 9        | RG-DR:1429                                         |
| `FOLLY_CFG_NO_COROUTINES=1` project flag                                                                                                                                                                                                                                                           | Task 9        | RG-DR:1141                                         |
| SceneDelegate in the Objective-C++ factory host                                                                                                                                                                                                                                                    | Task 9        | RG-DR:1163                                         |
| v10 `.ttf` references and the stray `MaterialIcons.ttf` removed from the iOS project; 43.6 MB `ios/output.txt` deleted                                                                                                                                                                             | Task 9        | RG-DR:1192                                         |
| Gradle wrapper validation before `./gradlew` in `homegroups-maestro-smoke`                                                                                                                                                                                                                         | Task 3        | RG-DR:1610                                         |
| `tsc --noEmit` and the ESLint ratchet as CI gates                                                                                                                                                                                                                                                  | Task 11       | — (Regroup's `typecheck:ratchet` pattern)          |
| React Navigation 7 routing: `navigationInChildEnabled` on the container (the Meetings tab's MeetingDetail and the post-onboarding routes did nothing); `popTo` at 4 back-to-ancestor sites (v7 `navigate` pushed duplicates). Found by the final review; the plan had no React Navigation 6→7 step | Final review  | —                                                  |

## 7. Pre-existing defects found (owner list)

Found during the upgrade and left unchanged on purpose: each is the same on `main`, and the op-log suites pin the
current behaviour. Each needs an owner decision or its own PR.

1. `GroupOverviewScreen.tsx:250`: `onSnapshot` gets one callback; on a listener error the snapshot is null and
   `snapshot.exists()` throws.
2. `GroupPhoneListScreen` queries `group_members`, not `members`, so the phone list is probably always empty.
3. `approveAdminRequest` sets `isAdmin` but never adds `'admin'` to `roles` (`makeAdmin` does).
4. `sponsorshipSlice.fetchSponsorshipAnalytics` (and `SponsorModel`) call `getTime()` on Firestore Timestamps: the
   thunk rejects for any group with a completed sponsorship.
5. `IntergroupReportScreen` loads by `reportId` but saves to `${groupId}_${reportMonth}`.
6. `SponsorModel.requestSponsorship` writes no `sponsorId` (the model has no importers).
7. `ChatModel.markGroupChatAsRead` writes the dotted key `readStatus.<uid>` with `setDoc(…, {merge: true})`, which
   stores a literal field name; `getUnreadCount` likely counts every message as unread.
8. `AnnouncementModel.create` returns `{id: docRef.id, ...announcement}`, so a caller-supplied `id` overrides the
   returned one (the written document is correct).
9. `unwrap()` rejects with a string, so `err.message` is undefined: ReferralDashboard always shows "Failed to generate
   referral code."; IntergroupGroups shows "Failed to affiliate group" when only the reload failed.
10. PII in logs: the `index.js` background handler logs the whole remote message; NotificationService logs the uid;
    Google sign-in logs the full result, including email, in `__DEV__`; `MeetingModel.update` logs the whole update
    payload. Overlaps the logging PRs #388–#390.
11. LocationPicker's "Use Current Location" passes a stale `placeName` (always undefined).
12. `MeetingModel.toFirestore` never writes `country`, though `fromFirestore` reads it.
13. `referralSlice.applyCode` has no production caller; the only real `applyReferralCode` path is in
    `CreateGroupScreen`.
14. Test hygiene: 4 "Cannot log after tests are done" warnings (GroupAnnouncementsScreen, GroupChatScreen suites); the
    `jest.setup.js` Apple mock lacks `Operation`/`Scope`, and the date-picker mock lacks `__esModule`.

## 8. Layout audit (Task 10)

Run on Debug builds against `homegroups-e2e`: Pixel 7 emulators at API 34 and 36 (3-button navigation) and an iPhone 17
Pro simulator (iOS 27). One row per inventory file, with result and fix, in
`docs/upgrade/react-native-0.88-layout-audit.md` (the plan named `docs/build/`, which `.gitignore`'s `build/` rule excludes). Android edge-to-edge broke layout that assumed the
system bars sat outside the window; RN 0.88's Yoga broke two layouts on both platforms. Fixes, each with a test that
failed first:

- **Native (found by launching):** RNFirebase 26's Crashlytics needs its Gradle plugin, or every Android build crashes
  at start (2d1d74fa); Android Debug could never reach Metro, because the network security config blocked cleartext
  (pre-existing; debug-only override, a87e7ab4).
- **Yoga 3:** absolute children are offset from the padding box edge, so onboarding's Skip sat under the Android status
  bar and could not be tapped (02c176bc); a `flex: 1` ScrollView in a sheet with only `maxHeight` collapsed the invite
  sheet to its title (db8e3e96).
- **Edge-to-edge, every screen:** tab bar under the navigation bar; limited-mode banner and OfflineBanner under the
  status bar; status-bar icons white on white (ae711204).
- **Keyboard:** seven screens left Android `behavior` undefined and relied on window resizing, which edge-to-edge stops;
  `useKeyboardAvoidance()` (ca7399be). Core KeyboardAvoidingView works inside a Modal on Android, so no keyboard library
  is added (the brief's Step 2 decision).
- **Modals:** every Modal is edge-to-edge on Android; page sheets, bottom sheets and the image viewers take
  `useModalInsets()`, sheets with inputs gain keyboard avoidance, and two sheets gain `onRequestClose` (0b5a65c5).
  `modalInsetSites.test.ts` makes every Modal file use the insets or be listed as reviewed.
- **SafeAreaView under navigators (found by the 2026-12-17 Maestro runs):** 48 screens used
  `react-native-safe-area-context`'s `SafeAreaView` with every edge, so on both platforms it padded
  the status bar again under each stack header and the system bar again above the tab bar.
  Screens now pass `UNDER_HEADER_EDGES` or `TAB_ROOT_EDGES` (`src/navigation/safeAreaEdges.ts`);
  `safeAreaEdgeSites.test.ts` lists every screen (824422c8).
- **Predictive back (targetSdk 36):** Android back closes modals that set `onRequestClose` (seen when a back press
  closed AuthModal on API 36); the two without it now have it.

iOS keyboard (simulator hardware keyboard disconnected): the group chat composer and the Enter Invite Code modal stay
above the software keyboard. Open: MeetingModal's fixed-height sheet has no keyboard avoidance; 29 rows the static audit
rated "check on device" were not walked one by one.

## 9. Verification

### 9.1 Suites and CI gates

| Check                                                                  | Result                                                                                                |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit` at `26581e54` (end of Task 7d-2, RNFirebase 25.1.0) | 0 errors                                                                                              |
| `npx jest --ci` at `26581e54`                                          | 112 suites, 695 tests, all passing (baseline 27/145)                                                  |
| Op-log identity at `26581e54`                                          | every earlier suite unchanged against its reference commit                                            |
| Namespaced-call greps (plan grep, default import, instance calls)      | 0 files                                                                                               |
| `node scripts/eslint-ratchet.js` (Task 11)                             | 703 problems in 282 file/rule pairs, all pinned; 702 after 7e (baseline updated)                      |
| `npx jest --ci scripts/` (Task 11)                                     | 5 suites, 34 tests, all passing (ratchet suite 14)                                                    |
| Android `assembleDebug`, JDK 17 (Tasks 3–6, local)                     | BUILD SUCCESSFUL                                                                                      |
| iOS `xcodebuild` Debug, simulator (Task 9)                             | BUILD SUCCEEDED; launched to the Welcome screen, `fabric: true`, no red box                           |
| CI on PR #385 at `710c1f09` (Task 3)                                   | Android build with wrapper validation green; `homegroups/mobile — test` red on one Jest timeout (§10) |

**Open:** the final numbers after Task 7e (RNFirebase 26.4.1, rebuilt pods and APK) and the first CI run of the new
`homegroups-mobile` gates are recorded here when they exist.

### 9.2 Simulator/emulator checkpoint and device runbook (Task 12)

**Automated (2026-12-09 to 12-11), Debug builds on `homegroups-e2e`, iPhone 17 Pro simulator (iOS 27) and Pixel 7
emulator (API 36):**

- The 8 existing Maestro flows had never run on a device. Harness fixes: `subflows/login.yaml` waits for the app,
  allows ~40 s after sign-in and returns to Home (a user who skipped onboarding is routed to the Meetings tab); `tapOn:
"Home"` text taps became the `tab-home` testID. `smoke-app-boot` and `qr-meeting-checkin` pass on iOS; the rest fail
  on flow selectors and test data, not app behaviour.
- New flows for the Task 12 checks: `maestro/flows/upgrade/` (README has the validation table). Passing: meeting
  finder map (both), QR screen (iOS), Meetings tab → meeting detail (both), onboarding as a seeker (both), chat info
  → group overview → back (both). These confirm the React Navigation 7 fixes on devices.
- Found and fixed on the way: the Login tab's password showed in clear text on Android (React reused Sign Up's Email
  input and flipped `secureTextEntry`; ac525b00).
- Pre-existing, fixed in separate PRs: Treasury permission-denied (missing `treasurerHandoffs` collection-group rule),
  chat send failing for every non-super-admin (client read of `user_bans`), chat/DM images denied (no Storage rule),
  group overview "Failed to load group data" (group-wide sponsorship read): PR #405 (rules, `getMyBanStatus`) and PR
  #406 (client). `homegroups-e2e` has no Firebase Storage set up.
- Not run: the comparison against a `main` build (an RN 0.72 build under Xcode 27), the date, layout, chat-photo,
  treasury-entry and group-link flows; Android runs were slowed by the emulator's host link degrading.

**Device runbook:** `homegroups/docs/operations/manual-tasks/2026-12-11-rn-0.88-device-pass.md` (owner Marcus Klein,
target 2026-12-18): real-device push, Google/Apple sign-in through the new SceneDelegate, scheme and universal links
cold and warm, camera/photo/document pickers and PDF export, maps, the React Navigation walks, layout and keyboard,
and the Hermes date comparison. Results go there or on PR #385.

## 10. Risks

- **iOS SceneDelegate deep links.** Google Sign-In's `openURL`, `RCTLinkingManager` and universal links now run in the
  scene delegate, cold start included. A regression would break the Google sign-in callback or invite links. Tasks 10
  and 12 must test cold and warm links and Google sign-in.
- **e2e Google and Apple Sign-In.** The debug keystore's SHA-1 and SHA-256 are registered on the `homegroups-e2e`
  Android app (2026-12-21). Still open: `homegroups-e2e` has only the email provider enabled, so its Android config
  has no `oauth_client` entries, and `src/services/firebase/auth.ts` hardcodes one `webClientId` for every build.
  Enabling Google (and Apple) in the e2e project's console, then either a per-build `webClientId` or safelisting the
  app's client id there, is an owner step. Email sign-in is unaffected.
- **`NSPhotoLibraryAddUsageDescription`.** The binary references `UIImageWriteToSavedPhotosAlbum` (through
  `react-native-image-picker`), so App Store upload needs the key (ITMS-90683). Added 2026-12-21 with draft wording
  ("Homegroups saves photos to your photo library only when you choose to save one"), pinned by
  `scripts/ios-purpose-strings.test.js`. The app never asks the picker to save, so iOS never shows it; the owner may
  reword it. Archive, device and signing builds are not run yet.
- **iOS moves from JSC to Hermes.** `Intl` and date formatting can differ, and Jest (Node) cannot see it: Task 12's date
  and time comparison.
- **Native behaviour unit tests cannot see:** edge-to-edge insets, modals under Fabric, keyboard avoidance, transparent
  Android status bars (Task 10); google-signin 17's runtime result; html-to-pdf options on device (Task 12).
- **CI Jest timeout.** On PR #385 the first test of `src/__tests__/GroupOverviewScreen.test.tsx` exceeded Jest's 5 s
  default on the runner (1.5 s locally, cold module load). Expect it again until that suite warms up outside the test
  or sets a timeout.
- **Pinned-as-is behaviours** (§7) look like bugs and are unchanged on purpose.

## 11. Rollback

Revert the squash commit. No store build has shipped, so there is no installed base to migrate. AsyncStorage stayed
on 2.x, so dev devices keep their stored flags. The branch changes no Cloud Functions, rules or server data; Release
builds still use `recovery-connect-cad4b`.

## 12. Follow-ups

- **RNFirebase 27 together with Stripe 0.84** (SPM and dynamic frameworks; RG-DR:1697). Neither moves alone.
- **Predictive-back modals** at targetSdk 36: Task 10 records the result; anything broken becomes its own fix.
- **Release `aps-environment`** entitlement (out of scope here).
- **The unregistered `recoveryconnect://` QR scheme** used by `MeetingQRCodeScreen`.
- **Owner review of the draft `NSPhotoLibraryAddUsageDescription` wording**, and the privacy manifest's
  data-collection declarations (launch-readiness blocker 7).
- **Shrinking `scripts/eslint-baseline.json`** (`npm run lint:ratchet -- --update`) as problems are fixed.
- **Deferred minors from the ledger:**
  - `TreasurerHandoffModel.ts:417` `getAcceptedHandoffsForUser`: a `collectionGroup`→`collection` mutant survives;
    assert the result in a new test (don't change the op-log shape).
  - `CreateGroupScreen.tsx:555` `applyReferralCode` callable name and payload are pinned by no test.
  - `MemberModel.ts:687-697` `updateUserAcrossMemberships` over-500 batch split is run by no suite.
  - `GroupModel` `notifyAdminRequestResult` now imports functions statically instead of an in-try `require`.
  - `__mocks__/firebase-modular/functions.js` ignores region, instance and callable options, so no suite can catch a
    wrong region or timeout; record them as a new log field only if earlier suites stay byte-identical.
  - `literatureSlice.ts` grew from 279 to 301 lines (two `items.push` calls split over lines).
  - The e2e guard matches the iOS E2E phase by name, not by its Debug-only condition.
- **AsyncStorage 3** once it lists a KSP version for Kotlin 2.2.21 (or with `kspVersion` overridden).
- **Retire the namespaced Jest mock layer** (`__mocks__/firebase-modular/namespaced-*.js`), as Regroup plans.
- **Older technical docs** (`homegroups/docs/technical/architecture.md`, `push-notifications.md`, `deep-linking.md`,
  `security-rules.md`) still show namespaced `functions().httpsCallable` snippets.
- **Owner list in §7.**
