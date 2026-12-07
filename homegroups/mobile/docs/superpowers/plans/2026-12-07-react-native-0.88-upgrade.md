# Homegroups Mobile: React Native 0.88 Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade `homegroups/mobile` from React Native 0.72.9 to **0.88.2** (React 19.3, New Architecture, Hermes on both platforms, Android targetSdk 36), keeping user-visible behaviour unchanged and `tsc` at 0 errors.

**Architecture:** One branch, one squash-merged PR, green at every commit. Behaviour is pinned before anything moves: Firebase operation-log tests on the money and membership paths, plus static tests for silent-failure patterns. Then the JS layer (RN, React, tooling, strict TypeScript API), the Android project, libraries, RNFirebase (namespaced → modular, by domain), the iOS project, and the layout/keyboard audit. Simulator and emulator runs come last. Regroup did the same upgrade in PR #160. This plan reuses its decisions, versions, harnesses and fixes, and leaves out what was Regroup-specific.

**Tech Stack:** React Native 0.88.2, React 19.3.0, TypeScript ^6.0.3, RNFirebase 26.4.1 (modular API), `@stripe/stripe-react-native` 0.83.0, React Navigation 7, Hermes, Fabric/TurboModules, AGP (from the RN Gradle plugin) / Gradle 9.4.1 / Kotlin 2.2.x, CocoaPods with static frameworks, Jest 29 via `@react-native/jest-preset`, Maestro.

**Spec:** There is no separate design spec. The requirements are the Global Constraints below. They are derived from:

- the upgrade-helper template diff `0.72.9..0.88.2` (rn-diff-purge);
- Regroup's spec `regroup/mobile/docs/superpowers/specs/2026-10-29-react-native-0.88-upgrade-design.md`;
- Regroup's decision record `regroup/mobile/docs/build/react-native-0.88-upgrade.md` (cited below as **RG-DR §/line**);
- Regroup's plan `regroup/mobile/docs/superpowers/plans/2026-10-30-react-native-0.88-upgrade.md` (**RG-PLAN Task n**);
- blocker 7 of `docs/launch-readiness/plan-homegroups-2026-12-07.md` (Play target SDK; app-level privacy manifest).

Read RG-DR before starting a task that names it. Its symptoms and fixes are the reason most steps below exist.

## Global Constraints

- Work in a worktree off `origin/main` (`git -C <path> …`, never `cd && git`); commit scope `homegroups-mobile`; new source files ≤ 300 lines (pre-commit).
- JS-only installs use `npm ci --ignore-scripts && npx patch-package` (postinstall runs `pod install`). Regenerate `package-lock.json` from scratch in Task 2; don't migrate the old tree (RG-DR:291).
- Versions: `react-native` 0.88.2; `react` and `react-test-renderer` 19.3.0; all `@react-native/*` 0.88.2; `@react-native-community/cli` 20.2.0 (+ `cli-platform-android`, `cli-platform-ios`); TypeScript ^6.0.3; `engines.node` `>=22.13`.
- Where Homegroups uses a library Regroup also upgraded, use Regroup's version exactly (RG matrix in Task 2). Otherwise use the newest version whose `peerDependencies` accept `react-native@0.88.2`, and record it in the decision record.
- Strict TypeScript API, migrated: **no** `customConditions` opt-out in `tsconfig.json`; `npx tsc --noEmit` = 0 errors at the end of every task from Task 2 on (owner decision 2026-12-07).
- `react-native-fbsdk-next` and the Facebook sign-in path are **removed** (owner decision 2026-12-07). Google and Apple sign-in remain.
- RNFirebase ends on **26.4.1**, modular API only in app code (namespaced test-mock layer may stay, as in Regroup). Do not go to 27 (SPM/dynamic frameworks; deferred, RG-DR:1697). Crashlytics stays (Homegroups has no Sentry).
- `@stripe/stripe-react-native` **0.83.0**, not 0.84+. 0.84's iOS SDK is SPM-only and needs dynamic frameworks, which conflicts with RNFirebase static linkage (RG-DR:1090).
- iOS: Hermes on (JSC no longer exists), New Architecture on, `use_frameworks! :linkage => :static`, `$RNFirebaseAsStaticFramework`, `$RNFirebaseDisableSPM`, `$StripeDisableSPM`. **One deployment target, 16.6, for the Podfile platform and every app build configuration.** Mismatched targets broke Regroup's Hermes launch (RG-DR:1429).
- Android: Gradle wrapper 9.4.1, compileSdk 37, targetSdk 36, minSdk 24, buildTools 37.0.0, NDK 27.1.12297006, Kotlin host files (`MainApplication.kt`, `MainActivity.kt`), `newArchEnabled=true`, `hermesEnabled=true`, `edgeToEdgeEnabled=true`, JDK 17. No Flipper.
- Gates on every commit: `npx jest --ci` green (baseline 27 suites / 145 tests, never lower), `npx tsc --noEmit` 0 errors (from Task 2), eslint on changed files, `.claude/agent-gates/verify-diff.sh --staged` (pre-commit). No test file is deleted or skipped. Homegroups has no `.snap` files, so Regroup's snapshot opt-in (RG-PLAN Task 1) is not needed.
- **No signed-in, Maestro or smoke run uses production.** Every run in Tasks 10 and 12 uses a Debug build on the `homegroups-e2e` Firebase project, checked by `npm run e2e:guard` (Task 8) immediately before the run. Today only iOS Debug does this; Android Debug ships the production `google-services.json`.
- **Order against the launch-readiness work** (`docs/launch-readiness/plan-homegroups-2026-12-07.md`): this branch starts after the security fix PR (members-create `roles`, group-doc field restriction, committed Storage rules), which touches only rules and functions. The mobile money-path fixes (readiness blocker 4, MUST-FIX 4/7/12) land **after** this merges, on the modular code, so Task 7 and those fixes don't both rewrite `groupsSlice`, `CreateGroupScreen` and `GroupDonationScreen`. If a money-path fix must land first, merge `main` into this branch and re-record the affected op-logs in their own commit.
- Out of scope (don't fix here, list in the decision record if met): the launch-readiness money-path and rules defects, store metadata, Release `aps-environment`, Detox (not run in CI; leave its config untouched), the unregistered `recoveryconnect://` QR scheme.

## Review Focus

1. **`.exists` read as a property after RNFB 22.** It is a method, so the property is always truthy, and 30 files read it. Missing docs look present with no error. Pinned by `exists-calls.test.ts` (Task 6).
2. **Android 13+ never shows the notification permission prompt.** targetSdk 36 requires `POST_NOTIFICATIONS` in the manifest, and it's absent today (the runtime request at `NotificationService.ts:64` silently no-ops). Pinned by `android-manifest.test.js` (Task 3).
3. **Icon names that don't exist in the v14 per-family packages render blank** (116 files import icons). Pinned by `iconNames.test.ts` (Task 4).
4. **The Stripe publishable key stops being inlined when the babel env plugin changes,** so card entry and PaymentSheet silently disable (`App.tsx:472-491`). Pinned by `babel-config.test.js` (Task 2).
5. **A FastImage `resizeMode` left unconverted is silently ignored by FastImage 10,** so chat photos lose `contain` and are cropped, with no error. Pinned by `fastImageFit.test.tsx` (Task 2). (The iOS purpose-string check stays in Task 9.)

---

### Task 1: Baselines and characterization on RN 0.72

**Files:**

- Create: `homegroups/mobile/docs/build/react-native-0.88-upgrade.md` (decision record, same section layout as RG-DR: summary, versions, deviations, verification, risks, rollback, follow-ups)
- Create: `homegroups/mobile/__mocks__/firebase-modular/` (copy of `regroup/mobile/__mocks__/firebase-modular/`, all 14 files including `namespaced-adapter.js` and `log.js`)
- Create: `homegroups/mobile/src/**/__tests__/*.oplog.test.ts` (one per surface listed below)
- Modify: `homegroups/mobile/jest.setup.js` (op-log suites opt in per file, as in RG-DR:108; global mocks unchanged)

**Interfaces:**

- Produces: the op-log harness (`__mocks__/firebase-modular/log.js` exports the normalized operation log that both API shapes write to); `*.oplog.test.ts` suites whose recorded logs must stay byte-identical through Task 7. Later tasks check that with `git diff <task-1-sha> -- '**/*.oplog*'`.

- [ ] **Step 1: Record baselines in the decision record.** `npx tsc --noEmit` (expected 0), `npx jest --ci` (expected 27/145), and an inventory: namespaced RNFB files per directory (models 15, store/slices 21, screens 62, components 8, services 5), 30 files reading `.exists`, 23 `KeyboardAvoidingView` files, 43 RN `<Modal>` files, 30 `width: '100%'` styles, 2 negative `zIndex`, 116 icon-import files, 93 `@react-navigation/stack` files.
- [ ] **Step 2: Copy the op-log harness** from Regroup and run `npx jest --ci`. Expected: still 27/145 (harness unused yet). Regroup's harness was built around Regroup's mocks; wiring it to Homegroups' `jest.setup.js` (32 `jest.mock` calls, 7 of them RNFB) is about a day. If it runs past that, split this task into 1a (harness) and 1b (suites), each with its own commit.
- [ ] **Step 3: Write op-log characterization suites, passing on the current namespaced code,** for these surfaces:
  - money: `groupsSlice` thunks that call `createGroupWithSubscription` / `requestAdminAccessWithSubscription`, `GroupDonationScreen` → `createStripePaymentIntent`, `TreasuryModel`;
  - membership and roles: `GroupModel` (join/leave/addMember), `MemberModel` (makeAdmin/removeAdmin/updateTreasurerStatus);
  - account: `UserModel` (update, addFcmToken), `authSlice.updateFcmToken`.
    Each test asserts the recorded log equals an inline expected log (collection paths, op types, field keys, callable names and payload keys).
- [ ] **Step 4: Run** `npx jest --ci`. Expected: all pass; suite count = 27 + new suites.
- [ ] **Step 5: Commit** `test(homegroups-mobile): baselines and Firebase op-log characterization before RN 0.88`.

### Task 2: React Native 0.88.2, React 19.3, tooling, strict TypeScript API, JS dependencies

**Files:**

- Modify: `homegroups/mobile/package.json`, `package-lock.json` (regenerated), `babel.config.js`, `metro.config.js`, `jest.config.js`, `jest.setup.js`, `tsconfig.json`, `.prettierrc.js`, `.gitignore`, `Gemfile`, `index.js`, `App.tsx`, `env.d.ts`, `react-native.config.js`
- Delete: `patches/@react-native-community+datetimepicker+7.6.2.patch`; the Facebook path in `src/services/firebase/auth.ts` (`:5`, `:381-385`) and its UI entry in `RegisterScreen`
- Create: `homegroups/mobile/scripts/babel-config.test.js` (new; Regroup's tests a different env plugin)
- Modify (Stripe 0.83): `App.tsx:472-491`, `src/screens/homegroup/CreateGroupScreen.tsx`, `src/screens/homegroup/GroupDonationScreen.tsx`, `jest.setup.js:233`
- Create: `src/screens/homegroup/__tests__/GroupDonationScreen.stripe.test.tsx` (if no existing test asserts the PaymentSheet arguments)
- Modify (FastImage 10): `src/components/chat/ImageViewer.tsx`, `src/components/chat/MessageBubble.tsx`, `src/screens/homegroup/GroupChatScreen.tsx`
- Create: `src/components/chat/__tests__/fastImageFit.test.tsx`
- Test: existing suite

**Interfaces:**

- Consumes: Task 1 op-log suites (must stay green and byte-identical).
- Produces: a JS tree on 0.88.2 that later tasks build natively. `process.env.STRIPE_TEST_PUBLISHABLE_KEY` is still inlined at bundle time.

- [ ] **Step 1: Write the failing `babel-config.test.js`.** Today the key comes from `homegroups/mobile/.env` through `react-native-dotenv`, which replaces `process.env.X` with the value from `.env`, falling back to the shell (`node_modules/react-native-dotenv/index.js:150-160`). The test must pin that. It creates a temp directory containing a `.env` with `STRIPE_TEST_PUBLISHABLE_KEY=pk_test_fixture`, deletes `STRIPE_TEST_PUBLISHABLE_KEY` from `process.env`, `chdir`s into the temp directory, and runs `babel.transformSync('const k = process.env.STRIPE_TEST_PUBLISHABLE_KEY;', { configFile: <path to babel.config.js>, babelrc: false, filename: 'x.js' })`. It asserts the output contains `"pk_test_fixture"`, and restores cwd and env afterwards. A second case asserts the preset is `module:@react-native/babel-preset`. Run it: fails on the preset assertion only.
- [ ] **Step 2: Apply the template diff's root-file changes** (`package.json` scripts and devDeps, `babel.config.js`, `metro.config.js`, `jest.config.js` → `preset: '@react-native/jest-preset'`, `tsconfig.json` extends `@react-native/typescript-config`, `.prettierrc.js`, `.gitignore`, `Gemfile`). Keep the project's `moduleNameMapper`, transformIgnore entries and setup files. Keep the `module:react-native-dotenv` plugin, bumped to 5.0.0. Don't switch to Regroup's `babel-plugin-transform-inline-environment-variables`: it reads only the shell, so a key kept in `.env` would silently stop being inlined. Delete `env.d.ts`'s unused `@env` module declaration.
- [ ] **Step 3: Set dependency versions.** Use the Global Constraints core versions plus this matrix (Regroup's versions where shared):

  | Package                                                                                                                                                                                                                                                                     | Target                                     |
  | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
  | `@react-navigation/native` / `stack` / `native-stack` / `bottom-tabs`                                                                                                                                                                                                       | 7.5.1 / newest 7.x / 7.21.0 / 7.21.0       |
  | `react-native-screens` / `safe-area-context` / `gesture-handler` / `svg` / `webview`                                                                                                                                                                                        | 4.30.1 / 5.11.0 / 3.4.0 / 15.16.0 / 14.0.1 |
  | `react-native-permissions` / `image-picker` / `@react-native-community/geolocation`                                                                                                                                                                                         | 5.6.3 / 8.3.0 / 3.4.0                      |
  | `@react-native-community/datetimepicker` / `@react-native-picker/picker` / `victory-native` / `react-redux`                                                                                                                                                                 | 9.2.2 / 2.11.4 / 37.3.7 / 9.3.1            |
  | `react-native-maps`, `@react-native-google-signin/google-signin`, `@invertase/react-native-apple-authentication`, `async-storage`, `clipboard`, `netinfo`, `slider`, `react-native-get-random-values`, `react-native-linear-gradient`, `react-native-modal-datetime-picker` | newest whose peers accept RN 0.88.2        |

  Remove `react-native-fbsdk-next`, `react-native-calendars`, `three`, `@types/three`, `stripe` (Node SDK), `react-native-debugger`, `@types/date-fns`, `metro-react-native-babel-preset`, `text-encoding` (and its polyfill in `index.js:5-16`; Hermes provides `TextEncoder`). Remove the gcanvas entry in `react-native.config.js:24-31`. Wire gesture-handler for the v7 JS stack (93 files use `@react-navigation/stack`): `import 'react-native-gesture-handler';` as the first line of `index.js`, and wrap the root of `App.tsx` in `<GestureHandlerRootView style={{ flex: 1 }}>`, as Regroup does on 0.88 (`regroup/mobile/index.js:23,65`, `regroup/mobile/App.tsx:6`). Native-package changes that need their own code edits (icons, document picker, html-to-pdf, RNFirebase) happen in Tasks 4–7. In this task bump those to versions that still compile against the old call sites, or leave them pinned.

- [ ] **Step 3a: `react-native-fast-image` 8.6.3 → 10.11.0, in this task.** The pinned 8.6.3 accepts only React 17/18, so the install in Step 4 fails without it. 10.x is the New Architecture native component (RN 0.83+); 8.6.9+ only widened the React peer ([CHANGELOG 10.0.0](https://github.com/DylanVann/react-native-fast-image/blob/main/CHANGELOG.md)). Its breaking changes that touch Homegroups:
  - **`resizeMode` is removed and silently ignored.** Change the 4 call sites to `objectFit="contain"`: `src/components/chat/ImageViewer.tsx:46`, `src/components/chat/MessageBubble.tsx:87`, `src/screens/homegroup/GroupChatScreen.tsx:778` and `:1095`. `ConversationsListScreen.tsx` sets none.
  - **Android now fades images in (300 ms).** Keep today's behaviour with `FastImage.setDefaults({ transition: false })`, called once in `App.tsx` before the first render.
  - **Unaffected:** `fallback`, children and progress listeners are not used (all 8 `<FastImage>` elements are self-closing).
  - **Tests:** first write `src/components/chat/__tests__/fastImageFit.test.tsx`. It renders `MessageBubble` (an image message) and `ImageViewer` and asserts the FastImage element has `objectFit: 'contain'` and no `resizeMode` prop. A second case asserts `FastImage.setDefaults` was called with `{ transition: false }` when `App` mounts. Then update the `react-native-fast-image` mock in `jest.setup.js:243-255`: drop `resizeMode`, add `setDefaults: jest.fn()`. The test fails on the old call sites and passes after.
- [ ] **Step 3b: `@stripe/stripe-react-native` 0.44.0 → 0.83.0 (exact), in this task,** so Task 3's first Android build doesn't compile a 2023 native module. 0.83.0 still exports `CardForm`, `createPaymentMethod`, `initPaymentSheet` and `presentPaymentSheet` (checked in its published typings), and Regroup found the JS API unchanged (RG-DR:1090). Write `GroupDonationScreen.stripe.test.tsx` first. It asserts `initPaymentSheet` receives `returnURL: 'homegroups-app://stripe-redirect'` and the client secret returned by the mocked `createStripePaymentIntent`, and that `CreateGroupScreen`'s submit calls `createPaymentMethod` with `paymentMethodType: 'Card'`. It must pass before and after the bump. The native side (`stripeVersion` in Task 3, the explicit Stripe pods in Task 9) is removed there.
- [ ] **Step 4: Run** `npm install` (lockfile regenerated), then `npx patch-package`, then `npx tsc --noEmit`. Fix every error to reach 0. This includes the strict TypeScript API changes: deep `react-native/Libraries/...` imports become root imports, and type renames per the `migrate-to-strict-api` skill. Install it first with `npx -y skills add react-native-community/skills --skill migrate-to-strict-api -y`; it is not installed yet. React 19 removed `defaultProps` on function components; Homegroups has none, so confirm with `grep -rn defaultProps src` (expected: no output).
- [ ] **Step 5: Run** `npx jest --ci` (all green; op-log diff vs the Task 1 SHA is empty) and `npx jest scripts/babel-config.test.js` (passes).
- [ ] **Step 6: Commit** `chore(homegroups-mobile): React Native 0.88.2, React 19.3 and JS tooling on the strict TypeScript API`.

### Task 3: Android project on the 0.88 template

**Files:**

- Modify: `android/build.gradle`, `android/app/build.gradle`, `android/settings.gradle`, `android/gradle.properties`, `android/gradle/wrapper/gradle-wrapper.properties`, `android/gradlew`, `android/gradlew.bat`, `android/app/src/main/AndroidManifest.xml`, `android/app/src/main/res/drawable/rn_edit_text_material.xml`
- Create: `android/gradle/wrapper/gradle-wrapper.jar` (9.4.1), `android/app/src/main/java/com/recoveryconnect/MainApplication.kt`, `MainActivity.kt`
- Delete: `MainApplication.java`, `MainActivity.java`, `src/debug/java/**/ReactNativeFlipper.java`, `src/release/java/**/ReactNativeFlipper.java`, `src/debug/AndroidManifest.xml` (if only Flipper)
- Create: `homegroups/mobile/scripts/android-manifest.test.js`
- Modify: `.github/workflows/ci.yml` (`homegroups-maestro-smoke` Android build: add `gradle/actions/wrapper-validation`, as `regroup-android-build` does at `ci.yml:445-525`)

**Interfaces:**

- Consumes: Task 2 JS tree.
- Produces: `./gradlew assembleDebug` succeeds in CI on every push to the PR.

- [ ] **Step 1: Write the failing `android-manifest.test.js`.** It parses `android/app/src/main/AndroidManifest.xml` and asserts `android.permission.POST_NOTIFICATIONS` is declared and that the App Links intent filters for `homegroups-app.com/join` and `recovery-connect-cad4b.web.app` `/join` and `/groups` plus the `homegroups-app` scheme are unchanged. Run: fails on `POST_NOTIFICATIONS`.
- [ ] **Step 2: Apply the template's Android changes, keeping Homegroups' customizations.** Keep: `applicationId`/namespace `com.recoveryconnect`, release signing from `MYAPP_RELEASE_*`, Firebase/google-services and the Maps key meta-data, `networkSecurityConfig`, permissions, intent filters, vector-icons fonts (until Task 4). Remove: Flipper deps and `FLIPPER_VERSION`, `native_modules.gradle` (the RN Gradle plugin autolinks), the four `@flyskywhy/react-native-gcanvas` includes, `stripeVersion`, the `androidx.core` 1.13.1 force, `android.suppressUnsupportedCompileSdk`, `disableJavaVersionAlignment`, and the per-subproject Java 11 bridge (JDK 17 throughout). Add `POST_NOTIFICATIONS`, `edgeToEdgeEnabled=true`, google-services 4.5.0, and the AGP 9 `buildConfig` opt-in through `finalizeDsl` in the root `build.gradle` (copy `regroup/mobile/android/build.gradle:40-55`; RG-DR:443-453). Port `MainApplication`/`MainActivity` to the template's Kotlin form (`regroup/mobile/android/app/src/main/java/com/rats/dev/*.kt` show it with a non-default package).
- [ ] **Step 3: Run** the manifest test (passes), then `cd homegroups/mobile/android && ./gradlew assembleDebug --no-daemon`. Expected: BUILD SUCCESSFUL. Library failures with AGP 9 follow RG-DR:443-460. Expect RNFirebase 21 to fail on missing `BuildConfig` until the root `finalizeDsl` opt-in from Step 2 is in. That's Regroup's exact case with RNFirebase 17 (RG-DR:444-452), so don't patch RNFirebase, which Task 6 replaces anyway. Record each fix.
- [ ] **Step 4: Open the draft PR** so CI builds Android on each push. **Commit** `chore(homegroups-mobile): Android project on the RN 0.88 template (Kotlin host, Gradle 9.4.1, targetSdk 36)`.

### Task 4: Vector icons on `@react-native-vector-icons` 14

**Files:**

- Modify: the 116 files importing `react-native-vector-icons/*` (MaterialCommunityIcons 103, Ionicons 14); `package.json`; `react-native.config.js:11-23`; `ios/RecoveryConnect/Info.plist` `UIAppFonts` (`:83-104`); `android/app/build.gradle` (drop `fonts.gradle`)
- Create: `src/components/__tests__/iconNames.test.ts` (adapt `regroup/mobile/src/components/__tests__/iconNames.test.ts`)

**Interfaces:**

- Produces: imports from `@react-native-vector-icons/material-design-icons` and `@react-native-vector-icons/ionicons` at 14.0.0. Component names and `name` props are unchanged unless the test flags them.

- [ ] **Step 1: Write `iconNames.test.ts`** (AST scan of every icon `name` literal, checked against the v14 family glyph maps). Run on the v10 imports: it must list unknown names or pass. Fix nothing yet.
- [ ] **Step 2: Switch the packages** (remove `react-native-vector-icons`, `@react-native-vector-icons/common` 11 and the stray `material-icons` 0.0.1; add the two v14 families). Rewrite the imports, and set `UIAppFonts` to only the v14 font files those two families ship.
- [ ] **Step 3: Run** `iconNames.test.ts` (0 unknown names), `npx tsc --noEmit` (0), `npx jest --ci` (green).
- [ ] **Step 4: Commit** `refactor(homegroups-mobile): vector icons on @react-native-vector-icons 14`.

### Task 5: Replace and upgrade the remaining native libraries

**Files:**

- Modify: the 2 `react-native-document-picker` files → `@react-native-documents/picker` 12.0.3 (call `keepLocalCopy` before reading a picked file, RG-DR:549); the 8 `react-native-html-to-pdf` files → 1.3.0; the 4 `react-native-modal-datetime-picker` / 6 `datetimepicker` files if their peers don't resolve; `jest.setup.js` mocks for each
- Test: the existing suites touching these screens, plus one new test per replaced API surface where none exists

**Interfaces:**

- Produces: no `react-native-document-picker` or `react-native-html-to-pdf@0.12` left in `package.json`.

- [ ] **Step 1: For each replaced library, write the test first.** It mocks the new module and asserts the caller passes the same inputs it passed before (picker types, pdf `fileName`/`html`). Run: fails on the import.
- [ ] **Step 2: Date pickers:** keep `react-native-modal-datetime-picker` with `@react-native-community/datetimepicker` 9.2.2 if `npm ls` reports no peer conflict; otherwise move the 4 files to `react-native-date-picker` 5.0.13 with Regroup's `patches/react-native-date-picker+5.0.13.patch`. Record each choice in the decision record.
- [ ] **Step 3: Run** the new tests, `npx tsc --noEmit` (0), `npx jest --ci` (green).
- [ ] **Step 4: Commit** `refactor(homegroups-mobile): maintained document picker, html-to-pdf, image and date-picker libraries`.

### Task 6: RNFirebase 25.1.0 (both APIs), `.exists()` fix, harness wiring

**Files:**

- Modify: `package.json` (all `@react-native-firebase/*` → 25.1.0); the 30 files reading `.exists`; `jest.setup.js` (route RNFB mocks through `__mocks__/firebase-modular/namespaced-adapter.js` so existing tests serve both shapes, RG-DR:761)
- Create: `src/__tests__/exists-calls.test.ts`

**Interfaces:**

- Consumes: Task 1 harness.
- Produces: an app compiling and passing on RNFB 25 with namespaced call sites unchanged except `.exists` → `.exists()`.

- [ ] **Step 1: Write the failing `exists-calls.test.ts`.** It scans `src/**/*.{ts,tsx}` (excluding `__tests__`) for `\.exists\b(?!\s*\()` on snapshot expressions and asserts zero matches. Run: fails with the 30 files listed.
- [ ] **Step 2: Bump RNFB to 25.1.0** and convert every `.exists` property read to `.exists()`. Run `npm dedupe` if any Firebase test fails with `... is not a function` from stale hoisted `@firebase/*` copies (RG-DR:649).
- [ ] **Step 3: Run** `exists-calls.test.ts` (passes), `npx tsc --noEmit` (0), `npx jest --ci` (green), and the op-log diff vs the Task 1 SHA (empty).
- [ ] **Step 4: Commit** `fix(homegroups-mobile): RNFirebase 25.1.0 and exists() as a method`.

### Task 7: Modular RNFirebase call sites by domain, then 26.4.1

**Files:**

- Modify: the RNFB-importing files (auth 77, firestore 61, functions 51 with 68 `functions().httpsCallable` calls, storage 5, messaging 4, crashlytics 3, analytics 1). One commit per group, in this order: **7a money** (`groupsSlice` subscription/claim thunks, `CreateGroupScreen`, `GroupDonationScreen`, `TreasuryModel`, treasury slices and screens); **7b membership and roles** (`GroupModel`, `MemberModel`, invites, admin requests, bans); **7c content** (announcements, group chat, DMs, meetings, literature, sobriety/milestones); **7d auth, profile, notifications and UI** (`services/firebase/*`, `UserModel`, `authSlice`, `NotificationService`, `NotificationHandler`, `index.js` background handler, crashlytics/analytics); **7e** bump to 26.4.1
- Test: each group's `*.oplog.test.ts` from Task 1, plus new op-log suites for any group surface Task 1 did not cover, committed first in that group's commit

**Interfaces:**

- Consumes: Task 6 (RNFB 25 with both APIs).
- Produces: zero namespaced calls in app code. Check: `grep -rnE "(firestore|auth|functions|storage|messaging|analytics|crashlytics)\(\)" src --include=*.ts --include=*.tsx | grep -v __tests__` prints nothing.

- [ ] **Step 1 (per group): Inventory** the group's files and write any missing op-log suite, passing on the namespaced code. Commit the suites first.
- [ ] **Step 2 (per group): Rewrite** the call sites to the modular API (`getFirestore`, `doc`, `collection`, `getDoc`, `setDoc`, `updateDoc`, `arrayUnion`, `serverTimestamp`, `httpsCallable(getFunctions(), name)`, `getAuth`, `onAuthStateChanged`, `getMessaging`, …). Use `Timestamp` from the modular export.
- [ ] **Step 3 (per group): Run** `npx tsc --noEmit` (0), `npx jest --ci` (green), and the op-log diff vs the Task 1 SHA (empty for every pre-existing suite). For 7a, have an independent reviewer compare the money diff against the RNFB 25 source, as Regroup did (RG-DR:781).
- [ ] **Step 4 (per group): Commit** `refactor(homegroups-mobile): modular RNFirebase — <group>`.
- [ ] **Step 5 (7e): Bump** all RNFB packages to 26.4.1, run the grep above (no output), `npx tsc --noEmit` (0), `npx jest --ci` (green). **Commit** `chore(homegroups-mobile): RNFirebase 26.4.1`.

### Task 8: Debug builds on `homegroups-e2e`, and a guard against production runs

**Files:**

- Create: `android/app/src/debug/google-services.json` (the `homegroups-e2e` client config for `com.recoveryconnect`; the google-services plugin uses a build-type directory's file over `android/app/google-services.json`; the pre-commit allowlist already covers `google-services*.json`)
- Create: `maestro/scripts/e2e-project-guard.js`, `maestro/scripts/__tests__/e2e-project-guard.test.js`
- Modify: `package.json` (`"e2e:guard": "node maestro/scripts/e2e-project-guard.js"`), `maestro/README.md` (run the guard before any flow)

**Interfaces:**

- Produces: `npm run e2e:guard -- <ios|android>`, which exits 0 only when that platform's Debug Firebase config is `homegroups-e2e` and the Release config is still `recovery-connect-cad4b`. Tasks 10 and 12 run it before every signed-in or Maestro run.

- [ ] **Step 1: Write the failing guard test.** Fixture configs, then assertions:
  - exit ≠ 0 when the Android debug `project_info.project_id` (or the iOS `GoogleService-Info-E2E.plist` `PROJECT_ID`) is `recovery-connect-cad4b` or the file is missing;
  - exit ≠ 0 when `project.pbxproj` no longer contains the Debug "Configure Firebase Environment (E2E)" phase;
  - exit 0 for `homegroups-e2e` with the phase present;
  - exit ≠ 0 if `android/app/google-services.json` (release) is not `recovery-connect-cad4b`.
  Run: fails (no guard).
- [ ] **Step 2: Add `android/app/src/debug/google-services.json`.** If `homegroups-e2e` has no Android app registered for `com.recoveryconnect`, stop: that's an owner console step (Firebase console → `homegroups-e2e` → add Android app `com.recoveryconnect` → download the config).
- [ ] **Step 3: Implement the guard** (Node, reads the JSON and plist directly). Run the guard test (passes) and `npm run e2e:guard -- android` and `-- ios` (exit 0). Then build `assembleDebug` from `homegroups/mobile/android`, and check the `processDebugGoogleServices` generated `values.xml` has `project_id` `homegroups-e2e`.
- [ ] **Step 4: Commit** `test(homegroups-mobile): Debug builds use homegroups-e2e; guard e2e runs against production`.

### Task 9: iOS project on the 0.88 template

**Files:**

- Modify: `ios/Podfile`; `ios/RecoveryConnect/AppDelegate.mm`, `AppDelegate.h` (RCTReactNativeFactory host; keep Objective-C++ like Regroup's `regroup/mobile/ios/rats/AppDelegate.mm`); `ios/RecoveryConnect/Info.plist`; `ios/RecoveryConnect.xcodeproj/project.pbxproj`; `ios/.xcode.env`
- Create: `ios/RecoveryConnect/PrivacyInfo.xcprivacy` (template's required-reason API entries only; data-collection declarations stay with launch-readiness blocker 7); `homegroups/mobile/scripts/ios-purpose-strings.test.js` (adapt Regroup's)
- Delete: `ios/main.m` if the factory host makes it redundant; `ios/output.txt` (43.6 MB tracked build log)

**Interfaces:**

- Consumes: Tasks 2–8 (all pods resolve).
- Produces: `pod install` and a simulator Debug build that launches.

- [ ] **Step 1: Write the failing `ios-purpose-strings.test.js`.** For every permission handler `setup_permissions` lists in the Podfile, `Info.plist` has the matching `NS*UsageDescription`. Run: fails or passes; it must pass at the end of this task.
- [ ] **Step 2: Rewrite the Podfile.**
  - **Platform:** 16.6; static frameworks; the three `$…DisableSPM`/static flags (Global Constraints); Hermes and New Arch on; the `react-native-permissions` `setup_permissions` list unchanged.
  - **Pods kept:** `react-native-google-maps`.
  - **Pods removed:** `SexyTooltip`, the duplicate `RNFBStorage`, the Stripe pods, Flipper lines, `__apply_Xcode_12_5_M1_post_install_workaround`.
  - **post_install removed:** forced `c++17` and `SWIFT_VERSION 5.0`, `VALID_ARCHS`, the BoringSSL/gRPC/abseil/fmt/Yoga per-target hacks. Reinstate a hack only when a build error names it, and record it.
  - **post_install added:** Regroup's `RCTComponent.h` header search path and `-DFOLLY_CFG_NO_COROUTINES=1` (RG-DR:1135, 1141) if the same errors appear.
- [ ] **Step 3: Port `AppDelegate.mm` to the factory host.** Keep it Objective-C++ and keep the file name: the pre-commit secret allowlist names `homegroups/mobile/ios/RecoveryConnect/AppDelegate.mm` for its Maps key, so a Swift port would fail every commit.
  - **Keep:** `[FIRApp configure]`, `GMSServices provideAPIKey` (unchanged literal; moving it is out of scope), the Google Sign-In `openURL` handling then `RCTLinkingManager`, and universal links.
  - **Remove:** `concurrentRootEnabled` and `sourceURLForBridge`; use the factory's bundle URL.
  - **Info.plist:** drop `UIRequiredDeviceCapabilities armv7`.
- [ ] **Step 4: Project settings.**
  - **Deployment target:** set 16.6 on every target and configuration (today 16.6 / 15.6 / 12.4).
  - **Bundle phase:** use the 0.88 template script, and apply Regroup's `with-environment.sh` quoting fix if the phase fails (RG-DR:1151). Keep the "Configure Firebase Environment (E2E)" phase and both RNFB phases.
  - **Privacy manifest:** add `PrivacyInfo.xcprivacy` to the app target.
- [ ] **Step 5: Run** `cd homegroups/mobile/ios && pod install` (succeeds), then the purpose-strings test (passes). `Podfile.lock` must resolve SDWebImage ≥ 5.21.4, which FastImage 10 requires; if it doesn't, run `pod update SDWebImage`. then `xcodebuild -workspace RecoveryConnect.xcworkspace -scheme RecoveryConnect -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' build` (BUILD SUCCEEDED).
- [ ] **Step 6: Commit** `chore(homegroups-mobile): iOS project on the RN 0.88 template (factory host, Hermes, New Architecture)`.

### Task 10: Edge-to-edge, layout and keyboard audit under Fabric

**Files:**

- Create: `homegroups/mobile/docs/build/react-native-0.88-layout-audit.md` (one row per file in the Task 1 inventories: KeyboardAvoidingView 23, Modal 43, `width: '100%'` 30, negative `zIndex` 2, plus any `fontSize` computed from layout; columns: file, pattern, platform result, fix)
- Modify: the files the audit marks broken
- Test: for each fix, a render test that pins the changed style prop or inset usage

**Interfaces:**

- Consumes: Tasks 3 and 9 builds.
- Produces: no screen content under the status bar, navigation bar or keyboard on Android API 34 and 36 and the iPhone simulator, across the audited files.

- [ ] **Step 1: Boot** the Debug builds (iPhone simulator; Android emulators at API 34 and 36) against `homegroups-e2e` only; run `npm run e2e:guard -- ios` / `-- android` first and stop if it fails. Walk each audited screen and fill the audit table. Known RN 0.88 patterns to check first:
  - `width: '100%'` cards collapsing → add `alignSelf: 'stretch'`;
  - negative `zIndex` drawing behind the screen → raise the sibling instead;
  - a font size that is 0 before layout crashes Android;
  - a `SafeAreaView` inside an Android `Modal` measures 0 → use the root insets;
  - edge-to-edge footers under the navigation bar → add `insets.bottom`;
  - predictive back at targetSdk 36 closing modals.
- [ ] **Step 2: For each broken row, write a test first, then fix.** Keep core `KeyboardAvoidingView`. Homegroups has no keyboard-manager, so Regroup's keyboard-controller migration (RG-PLAN Task 15) is **not** carried over unless the audit shows core KAV can't avoid the keyboard in a modal. If it can't, record the screens and stop for an owner decision before adding a library.
- [ ] **Step 3: Run** `npx tsc --noEmit` (0), `npx jest --ci` (green).
- [ ] **Step 4: Commit** `fix(homegroups-mobile): layout and insets under Fabric and edge-to-edge`.

### Task 11: CI gates and docs

**Files:**

- Modify: `.github/workflows/ci.yml` `homegroups-mobile` job (`:100-115`): install with `npm ci --ignore-scripts && npx patch-package`; add `npx tsc --noEmit` and `npx eslint src --max-warnings=0` (or the package's lint script) before tests
- Modify: `homegroups/mobile/CLAUDE.md`, `homegroups/CLAUDE.md` (versions, commands, the JS-only install command, Hermes/New Arch, modular RNFB rule, Stripe 0.83 pin and why); root `CLAUDE.md` gotcha line for `homegroups/mobile` if the install advice changes; Serena memories that state RN or RNFB versions (via Serena's memory tools; run `serena memories check`)
- Modify: `homegroups/mobile/docs/build/react-native-0.88-upgrade.md` (final: version matrix, deviations, every fix with RG-DR cross-reference, risks, rollback = revert the squash commit, follow-ups: RNFB 27 + Stripe 0.84, predictive-back modals, `aps-environment`, QR scheme)

- [ ] **Step 1: Edit** the CI job and push. Expected: `homegroups-mobile` green with tsc and lint steps, and the Android build green with wrapper validation.
- [ ] **Step 2: Update** the docs and memories listed. Run `npx prettier --check` on them.
- [ ] **Step 3: Commit** `ci(homegroups-mobile): tsc and lint gates; docs for RN 0.88`.

### Task 12: Simulator and emulator checkpoint, device runbook, merge

**Files:**

- Create: `homegroups/docs/operations/manual-tasks/2026-12-xx-rn-0.88-device-pass.md` (adapt `regroup/docs/operations/manual-tasks/2026-11-06-rn-0.88-merge-device-pass.md`)
- Modify: the decision record's verification section

- [ ] **Step 1: Run the 8 Maestro flows** in `homegroups/mobile/maestro/flows/` on the iPhone simulator and the Android emulator (API 34 and 36), against Debug builds pointed at `homegroups-e2e`, after `npm run e2e:guard` passes for each platform. Record pass/fail per flow and platform. Compare against the same flows on a `main` build: a flow failing on both is pre-existing, recorded and not fixed here.
- [ ] **Step 2: Signed-in smoke on both platforms:** email, Google and Apple sign-in; group list; group overview; chat send with a photo; treasury entry; create-group card form with a Stripe **test** card; donation PaymentSheet with a test card (both only if `homegroups-e2e` has the callables deployed with Stripe test keys; otherwise record "not run" and why); meeting finder map; QR code screen renders; push token written (`users/{uid}.fcmTokens` on the e2e project); notification permission prompt appears on Android 13+. **Hermes date and time check** (iOS moves from JSC to Hermes, and Jest runs on Node, so no unit test sees this): on both platforms, compare a meeting time, a sobriety-date counter, a chat timestamp and the treasury report date with the same screens on a `main` iOS build; any difference is a regression.
- [ ] **Step 3: Write the owner device runbook,** with a named owner and a target date in its header (Regroup's slipped to "pre-launch"). Real-device push (APNs sandbox), Google/Apple sign-in on device, universal and App Links, Hermes `Intl` date formatting, camera and photo pickers, PDF export and share, document picker, maps. There is no store build to upgrade in place from (none has shipped), so Regroup's upgrade-in-place section is omitted.
- [ ] **Step 4: Whole-branch gate.** Run `.claude/agent-gates/verify-diff.sh` on the branch (PASS), then mark the PR ready. Squash-merge after CI is green and the owner signs off on the runbook.

---

## Self-review notes

- **Coverage:** every template-diff area (root config, Android, iOS, package.json, tsconfig/strict API) maps to Tasks 2, 3 and 9. Third-party native deps map to Tasks 2 (incl. Stripe and FastImage), 4, 5, 6 and 7. Safe verification (no production writes) is Task 8. The two owner decisions are in Global Constraints and Task 2. Launch-readiness blocker 7's target SDK and privacy-manifest items are in Tasks 3 and 9.
- **Deliberately not carried over from Regroup:** snapshot opt-in (no `.snap` files); keyboard-controller and reanimated (no keyboard-manager here); notify-kit (no local-notification library here); Sentry phases; E2E variant schemes, bundled-env stamps and release guard; portal bundling; upgrade-in-place script.
