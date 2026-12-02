# React Native 0.88 upgrade: decision record

Scope: `regroup/mobile`, React Native 0.72.17 → 0.88.1. Started 2026-10-30.

This record says what was decided and done, and why. The design is
`docs/superpowers/specs/2026-10-29-react-native-0.88-upgrade-design.md`; the task-by-task plan is
`docs/superpowers/plans/2026-10-30-react-native-0.88-upgrade.md`. Sections are filled in as each task
lands, so a reader can stop at any point and see what is true on the branch.

## Contents

1. [Summary](#1-summary)
2. [Baselines before the upgrade](#2-baselines-before-the-upgrade)
3. [How behaviour is pinned](#3-how-behaviour-is-pinned)
4. [Pre-existing defects found](#4-pre-existing-defects-found)
5. [Audits](#5-audits)
6. [Decisions, by task](#6-decisions-by-task)
7. [Verification](#7-verification)

- [Appendix A: integration baseline and recovery targets](#appendix-a-integration-baseline-and-recovery-targets)
- [Appendix B: typecheck baseline mapping](#appendix-b-typecheck-baseline-mapping)

## 1. Summary

`regroup/mobile` moves from React Native 0.72.17 to **0.88.1**: React 19.3, the New Architecture
(Fabric and TurboModules) and Hermes on both platforms. Every native dependency is on a maintained
release that supports 0.88, and user-visible behaviour is meant to be unchanged.

**What changed, in short:**

- **Platform.** Android: Kotlin host, AGP 9.2.1, Gradle 9.4.1, no Flipper, edge-to-edge insets.
  iOS: `RCTReactNativeFactory` with a UIScene `SceneDelegate`, iOS 15.1, static frameworks.
- **Firebase.** RNFirebase 17.5 → 26.4.1, every call site on the modular API, rewritten domain by
  domain behind an operation-log characterization suite that stayed byte-identical (§3.1, Task 10).
- **Replaced packages.** Notifications on `react-native-notify-kit` (Task 11); keyboard on
  `react-native-keyboard-controller` (Task 15); per-family vector icons (Task 5); maintained document
  picker, file system, html-to-pdf and geolocation packages (Task 6); permissions 5 (Task 7); the
  native checkbox replaced in JS (Task 8); Sentry 8 (Task 12).
- **Held back, with reasons.** `@stripe/stripe-react-native` 0.83.0, not 0.84 (SPM-only iOS SDK needs
  dynamic frameworks; RNFirebase needs static; Task 13). `react-native-modal` 13.0.2 with a patch
  (RN 0.88 removed `InteractionManager`; Task 3).
- **Regressions found and fixed on this branch:** React 19 `defaultProps` in three components
  (Task 3); an Android crash on every sign-in (`RatsAvatar` font size 0, which the New Architecture
  rejects); an inverted keyboard-toolbar offset (Task 15); the iOS deployment target and a false
  date-picker TurboModule provider (first simulator run).
- **Bugs found on `main` along the way,** fixed in separate PRs and merged in: #165, #166, #167, #168
  (§6). Pre-existing defects that were left alone are in §4.

**Measured at the end** (§7): Jest 5,998 passed in 402 suites (from 5,264 in 328); typecheck
ratchet 121 (from 137); rules and integration as in §7. The Mac and device checks that need the owner
are listed in §7 as unverified.

## 2. Baselines before the upgrade

Measured on 2026-10-30 at `5586d23` (RN 0.72.17, RNFirebase 17.5.0), Linux, Node 22.

| Suite             | Command                                                                                                        | Result                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Unit              | `npx jest --ci`                                                                                                | 328 suites; 5,266 tests: 5,264 pass, 0 fail, 2 todo                                                       |
| Typecheck ratchet | `npm run typecheck:ratchet`                                                                                    | 137 errors (baseline 137)                                                                                 |
| Security rules    | `firebase emulators:exec --only firestore,storage,auth --project demo-test "… jest.config.rules.js"`           | 27 suites, 591 tests, all pass                                                                            |
| Integration       | `firebase emulators:exec --only firestore,auth --project demo-test "… jest.config.integration.js --runInBand"` | 6 suites, 48 tests: **29 pass, 19 fail** in-band (two identical runs); 28 / 20 in the first, parallel run |

The plan expected 27 passing integration tests and 21 failing. A parallel run measured 28 and 20, but
the suite is order-dependent (§4, item 6): `activity.emulator.test.ts` wipes the emulator while other
files run. The baseline is therefore the in-band result, 29 and 19, measured twice on RN 0.72 (a
worktree at `b5092c7`) with identical results. `regroup/mobile/CLAUDE.md` still says "24 of 48 currently fail"
and "240 tests" for the rules suite; Task 16 corrects both. Every failure is an assertion mismatch in
`activity.integration.test.ts` (3) or `activity.emulator.test.ts` (17), not an environment error;
they predate this work and are listed in Appendix A.

The emulator suites ran with `npx firebase-tools@15` and Java 21.

## 3. How behaviour is pinned

The upgrade rewrites code that has no other safety net, so the behaviour is recorded first, on RN
0.72, by tests that must keep passing unchanged.

### 3.1 Firebase operation log

**Problem.** The modular Firebase migration (Task 10) rewrites every Firestore call. Unit tests that
assert mock call chains (`firestore.collection(...).doc(...).set`) must be rewritten with the code, so
a mapping mistake can be copied into the test.

**Decision.** A normalized operation log, `__mocks__/firebase-modular/`. Both API shapes (namespaced
`firestore.collection('x').doc('y').get()` and modular `getDoc(doc(firestore, 'x', 'y'))`) write the same
entries to one in-memory store: `{ op, path, data?, options?, constraints? }`. Sentinels serialize as
`{ __fv: 'serverTimestamp' | 'increment' | … }`. Queries evaluate `where`/`orderBy`/`limit`/cursors
against the store, transactions refuse a read after a write (as Firestore does), `update` fails on a
missing document, and `Date` values are stored and read back as Timestamps.

The money and integrity tests (`*.oplog.test.ts(x)`, 12 files, 103 tests) assert outcomes and log
entries only, and stay **byte-identical from the Task 2 commit to the end of Task 10**. A wrong
mapping fails them instead of being absorbed into an edited expectation.

**Snapshot shape.** Before RNFirebase 22, `snapshot.exists` is a boolean; from 22 it is a method. The
mock follows the installed package version. Simulating the method shape against today's code fails
exactly the 7 tests whose not-found branch changes behaviour:

- `activity.ts`: week summary, update, delete and resolve;
- `treasury.ts`: `getFinancialRecord`;
- `reopenDispute.ts`;
- `guest.tsx`: `updateGuest`.

The other `exists` reads covered here already treat a missing document safely: `payments.ts`,
`activity.ts`'s `residentUidOf`, `useLiveHouseDisputes` and the paywall kill switch.

**Deviation from the plan.** The plan had the global namespaced mocks (`jest.setup.js`,
`__mocks__/firebase-setup.ts`) also write to the log. They are `jest.fn` stubs that 5,264 existing
tests configure per test, so changing them risks every suite for no gain. Instead, each op-log test
opts in with three `jest.mock` lines that route `firebase-setup`, `@react-native-firebase/firestore`
and `@react-native-firebase/functions` to the dual-shape mocks. The global mocks gain modular
functions in Task 9, when the code needs them. Beyond the planned file list, `setup.js` is the
`firebase-setup` stand-in and `log.d.ts` types the helpers for the tests. Each file is kept under 300
lines by splitting along its seams:

- `firestore-query.js`: query evaluation.
- `firestore-snapshots.js`: snapshots.
- `firestore-writes.js`: batches, transactions and sentinels.
- `timestamp.js`: Timestamps.

**Votes.** The plan named "the transaction's reads and writes" for `oxford/votes.ts`. Ballots have
gone through the `castOxfordVote` callable since 2026-07-07, with no client transaction, so the pinned
contract is the callable payload (house, vote, choice, never the client's guest id).

### 3.2 Wrappers

| Wrapper                                               | File                                    | What it pins                                                                                                                                                           |
| ----------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RatsModal` with the real `react-native-modal` 13.0.1 | `rats-modal.behaviour.test.tsx`         | backdrop press, hardware back (via the `BackHandler` listener), `onModalShow` / `onModalHide`, swipe props reach the library with the JS driver, unmount while visible |
| `RatsLoadingModal` with the real library              | `rats-loading-modal.behaviour.test.tsx` | loading → success → auto-hide after 1 s; error text; unmount                                                                                                           |
| `RatsCheckBox` in a real Formik `Field`               | `rats-checkbox.behaviour.test.tsx`      | value shown, testID, label, `onValueChange` without Formik, and two pre-existing defects (§4)                                                                          |
| `RatsScrollView`                                      | `rats-scroll-view.behaviour.test.tsx`   | `keyboardShouldPersistTaps` default and override, `on-drag` dismiss, indicator, `scrollEnabled`, container style; APSL-only props in a block Task 15 replaces          |

The swipe gesture itself is the library's (PanResponder touch history is not reproducible in Jest);
the Mac checkpoint exercises it.

Characterization commit: `b5092c7`. The byte-identical rule is checked with
`git diff b5092c7 -- '*.oplog.test.ts' '*.oplog.test.tsx'` (empty through Task 10).

## 4. Pre-existing defects found

Found while pinning behaviour on RN 0.72. None is caused by the upgrade. Each is pinned as found, so
fixing one is a visible, deliberate test change.

1. **Checkbox taps throw inside Formik.** _Fixed in Task 8 (owner decision, 2026-10-30)._ The native checkbox calls `onValueChange(boolean)`, and
   `RatsCheckBox` hands it to Formik's `field.onChange(name)`, which expects a string or an event
   (`formik` 2.4.9 `executeChange` reads `target.type` of `undefined`). A tap throws and the form value
   never changes. Every use goes through a `Field`. The one reachable use is the SignUp terms of
   service (`SignUpFormView.tsx:249`), and SignUp refuses to submit unless `termsOfService` is true
   (`SignUpForm.tsx:246`), so sign-up through that screen appears blocked on a device today. The
   other uses are in screens no navigator registers: HouseConfig phase rules
   (`HouseConfigFormView.tsx:154,167`) and the GuestUpdate/CreateGuest boolean fields
   (`GuestUpdateFormView.tsx:41`). **Owner decision needed** on whether Task 8 (the JS checkbox) fixes
   it, or a separate fix ships first.
2. **`RatsCheckBox` ignores `disabled`.** The prop is declared but never passed on, so a disabled
   form (`disabled={isSubmitting}`) still toggles. _Fixed in Task 8._ Only HouseConfig and
   GuestUpdate pass it, and no navigator registers either, so no reachable screen changes.
3. **`RatsScrollView` drops its container style when a caller passes one.** `{...props}` is spread
   last, so a caller's `contentContainerStyle` replaces the default (`flexGrow: 1`, centred, full
   width) instead of merging with it.
4. **`RatsPicker` passed an element where the picker needs a component (probable crash).**
   `react-native-picker-select` renders `<Icon testID="icon" />` (8.1.0 and 9.3.1 alike), and the
   wrapper passed `Icon={<IoniconsIcon … />}`. Rendering an element as a component type throws
   "Element type is invalid" in React 18 and 19 (measured on 19.3 in Jest). RatsPicker backs 11
   screens, NewAccount among them. Task 3 passes a component (`Icon={() => <IoniconsIcon … />}`),
   which the new types require. The Mac checkpoint confirms the picker on a device.
5. **`Weekdays` mutated a shared style.** Selecting a day assigned `backgroundColor` into the
   `StyleSheet` entry itself, so it applied to every later render of every weekday. Task 3 builds a
   new style object (same colour, no shared mutation).
6. **The integration suite is order-dependent.** `activity.emulator.test.ts` wipes the whole
   emulator (`clearEmulatorData()`) in `beforeEach`, while Jest runs the integration files in
   parallel workers against the same emulator. Results vary between runs. Runs with `--runInBand`
   are reproducible; Appendix A uses in-band numbers from Task 3 on. _Fixed 2026-11-14:_ `clearEmulatorData`
   now deletes only the given guest's activities and `{guestId}_` week summaries
   (`firebase-test-utils.emulator.test.ts` pins it). In band and in three parallel runs the
   suite gives the same 37 pass, 20 fail, with identical failures; before, parallel runs failed 3–4
   more tests in `activity.integration` and `weekSummary.integration`. _The 20 remaining failures,
   fixed 2026-11-14:_ 18 were `activity.emulator.test.ts`, written against an older
   `logActivity`/`getActivities` signature and hidden behind `as any` casts (no `loggedBy`, so the
   rules denied every create); it now uses the current API with no casts. The other 2 logged at
   today's date but listed a fixed week in February 2026; they now log inside that week. All 57
   pass, in band and in parallel.

## 5. Audits

### 5.1 Deep imports (`react-native/Libraries/…`)

All in tests or the Jest setup; none in app code:

- `jest.setup.js:370`: `Libraries/Settings/Settings`.
- `Libraries/Linking/Linking`:
  - `__tests__/App-test.tsx:29`;
  - `StalePendingBanner.test.tsx:6`;
  - `StripeSettingsScreen.test.tsx:116`;
  - `Splash.test.tsx:120`.

### 5.2 Test mocks of packages that are removed or replaced

Each task that removes a package replaces these mocks (never the test cases).

| Package                                                                  | Mocked in (besides `jest.setup.js`)                                                     | Task |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ---- |
| `react-native-keyboard-manager`                                          | `HouseChat.test.tsx`, `OperatorSetupWizard.test.tsx`, `DirectChat.test.tsx`             | 15   |
| `react-native-keyboard-aware-scroll-view`                                | `CreateGuest.test.tsx`; the `rats-scroll-view` tests rely on the global mock            | 15   |
| `react-native-push-notification`                                         | `rentReminder.test.ts`, `ResidentPayment.test.tsx`, `GuestHome.test.tsx`                | 11   |
| `@react-native-community/push-notification-ios`, `@notifee/react-native` | global only                                                                             | 11   |
| `react-native-document-picker`                                           | `DocumentListScreen.test.tsx`, `GuestImportScreen.test.tsx`                             | 6    |
| `react-native-fs`                                                        | `GuestImportScreen.test.tsx`                                                            | 6    |
| `react-native-html-to-pdf`                                               | `GuestHome.test.tsx`                                                                    | 6    |
| `react-native-geolocation-service`                                       | `src/integration/setup.ts` (orphan)                                                     | 6    |
| `@react-native-community/geolocation` (kept, re-configured)              | `HouseSearchScreen.test.tsx`                                                            | 6    |
| `@react-native-community/checkbox`                                       | `rats-checkbox.test.tsx`, `rats-checkbox.behaviour.test.tsx`, `SignUpFormView.test.tsx` | 8    |
| `react-native-vector-icons/*`                                            | 28 component and screen tests                                                           | 5    |
| `@react-native-firebase/crashlytics`                                     | `src/integration/setup.ts` (orphan)                                                     | 3    |
| `@react-navigation/stack`, `react-native-modal-datetime-picker`          | global only                                                                             | 3    |
| `react-native-best-viewpager`                                            | `OperatorSetupWizard.test.tsx`                                                          | 3    |
| `moment-timezone`                                                        | `Complaint.test.ts`, `Notification.test.ts`, `Room.test.ts`                             | 3    |

The plan named two `moment-timezone` mocks; there are three (`Room.test.ts` too).

### 5.3 Keyboard

The full before-inventory is `docs/build/react-native-0.88-keyboard-audit.md` (every field, its
container, props, modal, lists, footer and Android handling, with file:line). The findings that
shape Task 15:

- **45 files have text fields**; 42 are reachable (about 114 fields). Four components wrap a
  `TextInput`: `RatsTextInput`, `RatsNumericInput`, `RatsSearchBar` and the Google Places wrapper.
- **28 reachable numeric, decimal, number or phone pads, not 19.** The plan's figure missed the 11
  `RatsNumericInput` fields, whose numeric keyboard is the component default. On iOS,
  IQKeyboardManager's toolbar suppresses React Native's own number-pad Done bar. Without it, React
  Native adds one only when `returnKeyType="done"` is set, which 1 of the 28 does
  (`ResidentPayment.tsx:415`). The toolbar replacement is therefore required, not cosmetic.
- **No global keyboard-manager setup**: the app runs on library defaults. Prev/Next are off by
  default, so today's toolbar is most likely Done-only (to confirm on a device at the checkpoint).
- **Only HouseChat disables IQKeyboardManager** (BaseChat via `useChatLogic`), and lifts its composer
  itself. **DirectChat leaves it on**: its absolutely positioned composer is lifted only by
  IQKeyboardManager on iOS and by `adjustResize` on Android.
- **HouseSetup changes the keyboard distance app-wide** (`normalize(100)` on the address field's
  focus) and never resets it. Its Android branches never run.
- **Android**: `adjustResize` is the only mechanism for most screens. `RatsScrollView` enables APSL
  on Android only where a caller passes `enableOnAndroid` (4 call sites). Edge-to-edge (targetSdk 36)
  removes `adjustResize`'s effect, which is why keyboard-controller replaces it.
- **Fields only IQKeyboardManager keeps visible on iOS**: long forms in a plain `ScrollView`
  (FinancialRecordForm, IntakeFormScreen, ApplyScreen and others), dialogs with no avoiding view
  (DischargeGuestModal), and stacked modals (ChoreSetup, PhaseConfigSetup).
- **Unreachable code**: `GuestUpdate/`, `CreateGuest/`, `HouseConfig/`, and
  `Oxford/BusinessMeetingDetail.tsx`, which `BusinessMeetings.tsx:109` navigates to by a route name
  no navigator registers.

## 6. Decisions, by task

### Task 1: the snapshot opt-in (temporary)

The owner allowed loosening the gates "only to the extent that is absolutely necessary". The
upgrade changes renderer markup in snapshot files, which `verify-diff.sh` blocks outright. The
opt-in excuses exact repo-relative `.snap` paths named in `VERIFY_DIFF_APPROVED_SNAPSHOTS`, set per
command; every other rule and every unlisted snapshot still fails. Tested with: unset, the exact
path, `''`, `':'`, a prefix, a glob and another path; only the exact path passes. Task 17 reverts it.

### Task 3: React Native 0.88.1, React 19.3 and the JS dependencies

**Installed.**

| Package                           | Version                      |
| --------------------------------- | ---------------------------- |
| `react-native`, `@react-native/*` | 0.88.1                       |
| `react`, `react-test-renderer`    | 19.3.0                       |
| `@react-native-community/cli*`    | 20.2.0                       |
| TypeScript                        | 6.0.3                        |
| Stripe RN                         | 0.84.0 (0.83.0 from Task 13) |
| Sentry RN                         | 8.33.0                       |
| gesture-handler                   | 3.4.0                        |
| screens                           | 4.30.1                       |
| safe-area-context                 | 5.11.0                       |
| react-redux / redux               | 9.3.1 / 5.0.1                |
| i18next / react-i18next           | 26.5.11 / 17.1.9             |
| `react-native-modal`              | 13.0.2 (patched)             |

The remaining versions are as spec §5.4. The packages later tasks replace stay at their current
versions:

- Firebase 17.5;
- notifications, keyboard;
- document picker, fs, html-to-pdf, geolocation;
- checkbox, icons, permissions.

They are mocked in Jest; Task 4 is the first native build.

**The lockfile is regenerated, not migrated.** `npm install` against the 0.72 lockfile failed with
`ERESOLVE`: the lock's React 18 tree and the removed `react-native-modal-datetime-picker` still held
the old `@react-native-community/datetimepicker`. Removing `node_modules` alone did not help.
Regenerating from `package.json` resolved cleanly without `--legacy-peer-deps`. Packages this task
does not name stay inside their declared ranges.

**TypeScript 6, not 5.x.** The plan held TypeScript at the newest 5.x if 6 added errors.
Measured on the same tree, `tsc` 6.0.3 and 5.9.3 report the identical 187 errors, so the template's
`^6.0.3` stays. `tsconfig.json` extends `@react-native/typescript-config` and keeps the app's two
overrides (`jsx: react`, `target: ES2020`), so only the base changed.

**The `react-native-modal` patch.** RN 0.88 removed `InteractionManager`: in `__DEV__` the export
throws on access; in release it is `undefined`, so `createInteractionHandle()` throws. The patch
(`patches/react-native-modal+13.0.2.patch`) removes the import and the 2 create / 3 clear calls.
They only held back `runAfterInteractions` work during animations, and the app schedules none. No
other installed library references `InteractionManager`. The Task 2 behaviour tests pass against the
patched library.

**Obsolete patches deleted.**

- `react-native+0.72.17.patch` fixed Yoga's `operator"" _pt` literals for newer Clang; 0.88's Yoga
  has none.
- The two datetimepicker patches changed `YGNodeRef` to `YGNodeConstRef`, which 9.2.2 already uses.
  One was for 7.7.0, a version that was never installed.

**React 19 runtime changes found and fixed.**

- **`defaultProps` on function components is ignored.**
  - `Can`, `RatsPicker` and `RatsRadioButtonGroup` relied on it. `Can` without `yes` or `no` now
    threw (caught by `Can.test.tsx`). `RatsPicker` read `getPickerItems`, `field` and `form` from
    defaults, so a picker rendered without `items` would crash.
  - All three moved to destructuring defaults, which apply under the same rule (only when a prop is
    `undefined`). Props that were defaulted but never read (`disabled`, `placeholder`, `style`,
    `mode`, `flexDirection`) are dropped.
  - Nothing else React 19 removed is used: no `contextTypes`, string refs, `propTypes` or
    `findDOMNode`.
- **Callback refs that return a value.** React 19 treats a returned function as a cleanup, and the
  types now require `void`. The `rats-picker` and `BaseChat` refs return nothing now.
- **`RatsPicker`'s `Icon`** (§4, item 4).

**Type-level changes, fixed in code.**

- **The global `JSX` namespace is gone** (React 19 types): 42 uses in 26 files become `React.JSX`.
- **`RefreshControl`'s `onRefresh`** is typed `() => void | Promise<void>`, and react-query's
  `refetch` returns a result. RN ignores the return value (`this.props.onRefresh &&
this.props.onRefresh()`), so 7 screens wrap the call; runtime is unchanged.
- **Smaller type fixes:**
  - `useRef` needs an argument;
  - `AppState.currentState` may be `null`;
  - RN style types are read-only (`NewMeeting` builds new objects; `Weekdays`, §4 item 5);
  - `SignUpWebView`'s ref type.

**RN 0.87/0.88 API changes.**

- `StatusBar` dropped `backgroundColor` and `translucent`. `IOSStatusBar` keeps `backgroundColor` for
  its spacer View and no longer forwards it, and a new test pins that.
- `i18n.ts` drops `compatibilityJSON: 'v3'`, which i18next 26 removed; the resources have no plural
  keys.
- `UserInfo` takes `SafeAreaView` from safe-area-context.
- `FilterForm` loses an unused gesture-handler import.

**Sentry 8 privacy.** `sendDefaultPii: false`, `attachScreenshot: false` and
`attachViewHierarchy: false` are now explicit, and replay stays unconfigured. A new test pins all of
it, because screens show residents' names, recovery and payment details.

**Jest.**

- **Preset:** `@react-native/jest-preset` in both configs.
- **Removed mocks:** mocks of removed packages are gone (`@react-navigation/stack`,
  `react-native-modal-datetime-picker`, crashlytics, `react-native-best-viewpager`, `moment-timezone`
  in three entity tests). No test case changed.
- **Deep RN mocks:** RN 0.88's root exports read the deep module's `default`
  (`require('./Libraries/Linking/Linking').default`). The five mocks of `Libraries/Linking/Linking`
  and `Libraries/Settings/Settings` now return `{ __esModule: true, default: … }`. That path is the
  one RN's own preset mocks, so it is stable.
- **Virtual mocks:** a mock of an installed package must not be `{ virtual: true }`. Under the new
  resolver the real module wins (commit `783fdbc` described the same trap), so the two checkbox test
  mocks drop the flag.

**ESLint.** `no-restricted-imports` makes `react-native-modal` importable only from `rats-modal` and
`rats-loading-modal`.

**Verification (Task 3).**

| Check                  | Result                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| Unit                   | 344 suites, 5,389 passing (2 new cases), no snapshot changes                                                  |
| Typecheck ratchet      | 126 errors, baseline regenerated (Appendix B)                                                                 |
| ESLint, changed files  | no new errors (each file compared with its `HEAD` version under the new config)                               |
| Rules                  | 591 / 591                                                                                                     |
| Integration            | see Appendix A (in band or in parallel since §4 item 6 fix)                                                   |
| Android release bundle | `react-native bundle --platform android --dev false` builds; it carries the `regroup-e2e-variant=none` marker |

### Task 4: the Android project

Applied from the 0.88.1 template (`@react-native-community/template@0.88.1`), keeping every Regroup
block: the e2e build types, bundled-env stamps, release guard, Sentry, google-services, signing and
version. CI (`maestro-smoke` then, `regroup-android-build` since 2026-11-06) is the compile gate: this environment cannot reach `dl.google.com`, so
Gradle cannot resolve AGP locally.

**Versions.** Gradle 9.4.1 (template wrapper files); AGP from the React Native plugin (9.2.1);
compileSdk 37, targetSdk 36, buildTools 37.0.0, NDK 27.1.12297006. minSdk goes from 23 to 24, which
is RN 0.88's floor. Kotlin is 2.2.21, the newest 2.2.x and Stripe RN 0.84's declared version (the
template ships 2.2.0). google-services is 4.5.0 (RNFirebase 26's version).

**Host in Kotlin.**

- `MainApplication.kt` uses `getDefaultReactHost(…)` and `loadReactNative(this)`.
- `MainActivity.kt` keeps the component name `rats`, uses `DefaultReactActivityDelegate(…,
fabricEnabled)`, and sets react-native-screens 4.x's `RNScreensFragmentFactory` before
  `super.onCreate(savedInstanceState)`. The 0.72 code passed `null`, which dropped all saved state to
  avoid restoring screen fragments without their views; the factory does that restoration correctly.
- Flipper (both `ReactNativeFlipper.java` and its dependencies) is gone, so the e2e `sourceSets`
  that only existed for the release Flipper stub are gone too.

**Removed 0.72 workarounds**, each now handled upstream or obsolete:

- the root `subprojects { afterEvaluate }` block: the RN 0.88 plugin sets library namespaces and
  aligns Java/Kotlin targets;
- the Crashlytics classpath (the package is gone);
- the `stripeVersion` pin (wrapper 0.84.0 declares native 23.25.1; 0.83.0 from Task 13 declares 23.24.0);
- the `androidx.activity` force and its explicit 1.7.0 dependencies, which would pin newer
  libraries down;
- the `native_modules.gradle` applies (CLI 20 no longer ships the file;
  `autolinkLibrariesWithApp()` and `com.facebook.react.settings` replace them);
- the `buildConfig` opt-in (no code reads `BuildConfig` now);
- the ABI-split block (splits were disabled, so it never ran; it also used AGP's removed
  `OutputFile`);
- JitPack (no remaining dependency is hosted there);
- Jetifier.

**Gradle 9 / AGP 9 adjustments.**

- The bundled-env stamp path uses `layout.buildDirectory` instead of `buildDir`.
- The release ProGuard file becomes `proguard-android-optimize.txt`, because AGP 9 rejects
  `proguard-android.txt`. Minify stays off, so nothing changes at runtime.
- `gradle.properties` takes the template's `newArchEnabled=true`, `edgeToEdgeEnabled=true`,
  `android.builtInKotlin=false` and `android.newDsl=false`. The app's memory and worker settings
  stay.

**Temporary patch.** `patches/react-native-push-notification+8.1.1.patch` makes the library
configure on Gradle 9 / AGP 9:

- removes `jcenter()`;
- switches to the optimize ProGuard file;
- defaults its appcompat to AndroidX, its own `supportLibVersion < 20` switch. The old default,
  `com.android.support:appcompat-v7`, was what needed Jetifier.

It is deleted with the package in Task 11.

**What the first CI build found.**

- **Missing `BuildConfig`.** `@react-native-community/checkbox` declares `BuildConfig` fields, and
  AGP 9 no longer generates `BuildConfig` unless a module opts in. The RN 0.88 plugin opts in only
  the libraries that apply `com.facebook.react`. Every other library with such fields does apply
  it, and the 0.72 root bridge had opted in every module. The checkbox was due to be replaced in
  Task 8 anyway, so Task 8 was brought forward rather than patching a library about to be deleted.
- **Missing `BuildConfig`, again.** The second build stopped at `react-native-firebase_analytics`
  17.5. All seven RNFirebase 17 packages declare `BuildConfig` fields without the opt-in, and
  Task 9 replaces them. Rather than seven temporary patches, the root `build.gradle` opts in every
  library module that left `buildConfig` unset, the one thing the 0.72 bridge did that AGP 9
  still needs. It registers on `com.android.library` and sets the value in `finalizeDsl`, before
  AGP finalizes the module. It is removed once CI shows no installed library needs it.
- **The legacy ProGuard file.** AGP 9 refuses `getDefaultProguardFile('proguard-android.txt')` at
  configuration time, whatever the minify setting ([rnmapbox/maps#4281](https://github.com/rnmapbox/maps/issues/4281)).
  `react-native-date-picker` 5.0.13, which is kept and is the latest release, still uses it.
  `patches/react-native-date-picker+5.0.13.patch` switches it to the optimize file; its release
  minify is off, so nothing changes at runtime. Drop the patch once upstream changes.
- **Other configuration-time breakages.** A sweep of every native module found no other
  `jcenter()`, legacy ProGuard file, Kotlin Android extensions or removed `maven` plugin.
  `lintOptions` and `packagingOptions` still configure under `android.newDsl=false`; current
  libraries such as screens, svg and safe-area use them.
- **A new `debugOptimized` build type.** The RN 0.88 plugin adds it to every app (a debug build with
  release-optimized native code). It is debuggable, so it has no bundle task and no guard applies.

**Manifest.** `POST_NOTIFICATIONS` is declared (targetSdk 36: Android 13+ shows no notification
without it) and `supportsRtl` is set (template). Cleartext stays as it was: none in release,
debug's own manifest allows Metro, and e2eEmulator's network security config allows only
`10.0.2.2`. The template's `${usesCleartextTraffic}` placeholder is not adopted, so
`scripts/verify-android-variants.sh` checks the same thing as before.

**Guards fail closed.** The release guard, the bundled-env stamps, `E2E_VARIANT` and the e2e Sentry
skip attach to tasks by name, and the `onVariants` block returned silently when a bundle task was
missing. A `gradle.projectsEvaluated` check in `app/build.gradle` now stops every build if:

- `preReleaseBuild` does not depend on `regroupReleaseGuard`;
- any of `createBundle{Release,E2eEmulator,E2eStaging}JsAndAssets` is missing or does not depend on
  its stamp;
- the e2e Sentry-upload skip matches no task for an e2e variant.

The check uses the task names, because Sentry 8 registers its upload tasks in its own `onVariants`
callback, which has run by then.

**Permanent CI step** (in the `regroup-android-build` job, called `maestro-smoke` until 2026-11-06, after `assembleDebug`) checks three things:

- `assembleRelease --dry-run` runs `regroupReleaseGuard` before `createBundleReleaseJsAndAssets`;
- `assembleE2eEmulator --dry-run` runs `regroupBundledEnvStampE2eEmulator` and not the release
  guard;
- the guard, run with `STRIPE_PUBLISHABLE_KEY=pk_test_x`, exits non-zero with its own
  `a release build requires a pk_live_ key` refusal.

`verify-workflow-hardening.test.sh` passes with the change.

### Task 5: vector icons on @react-native-vector-icons 14

`react-native-vector-icons` 9 is replaced by the three families the app uses,
`@react-native-vector-icons/{fontawesome5,ionicons,material-icons}` 14.0.0. They are imported
from their `/static` entry, the one for apps without Expo. The root entry exists for Expo's dynamic
font loading, and its `require('…ttf')` would also bundle every font into the JS assets.

**FontAwesome5 keeps v9's style selection** (`src/components/rats-icon/font-awesome-5.tsx`).

- **v9 behaviour:** v9 took a `solid` flag. When the glyph was missing from that style, it fell back
  to the first style that had it (brand, regular, solid), so `<FontAwesome5 name="cog" />` drew
  the solid cog.
- **v14 behaviour:** v14 takes `iconStyle`, defaults to regular, and draws a blank glyph with a
  console warning.
- **Why a wrapper:** a straight codemod would have silently blanked every solid-only icon rendered
  without `solid`.
- **The wrapper:** `RatsFontAwesome5` keeps the v9 props and picks `iconStyle` with v9's rule.
- **Enforcement:** ESLint allows the FontAwesome5 package only in that file, and bans
  `react-native-vector-icons` outright.
- **Glyph sets:** v9's and v14's FontAwesome5 sets are identical, apart from one brand icon the app
  does not use (`tripadvisor`). Dynamic FontAwesome5 names therefore cannot regress.

**Names.** `src/components/__tests__/iconNames.test.ts` parses the source with the TypeScript AST.

- Every literal icon name (both arms of literal ternaries, and `ClickableIcon`'s `iconProps.name`)
  must exist in its family's v14 glyph map.
- The 23 dynamic-name sites are pinned to a reviewed list, so a new one fails the test until it is
  reviewed.
- Written before the migration, it failed on exactly the three expected names.
- Ionicons 7 dropped the platform aliases. In v9, `md-arrow-down` and `ios-calendar` are the same
  codepoints as `arrow-down` and `calendar`, so those are the new names: RatsPicker, DayTimeWidget
  and RatsDatePicker.

**Removed.**

- `react-native-vector-icons`, `@types/react-native-vector-icons`.
- On Android, `fonts.gradle` and `fix-vector-icons.gradle`: each v14 family module copies its own
  fonts into its assets.
- The iOS font plist and the bundled `.ttf` copies change in Task 13 (`rnvi-update-plist`).

**Tests and snapshots.**

- Every icon mock points at the v14 static entries: 8 global, 44 in 28 test files. No case changed.
- Four snapshots in three files change only in the icon's props, `solid={true}` → `iconStyle="solid"`.
  One solid-only glyph gains `iconStyle="solid"`, which is the v9 fallback made explicit.
  Committed with the snapshot opt-in naming those three files.

### Task 6: document picker, file system, html-to-pdf, geolocation

**`react-native-document-picker` 9.3.1 → `@react-native-documents/picker` 12.0.3** (the same
project, renamed).

- `pickSingle` / `isCancel` become `pick` (which returns an array) and
  `isErrorWithCode(e) && e.code === errorCodes.OPERATION_CANCELED`. A cancel still shows nothing
  and logs nothing.
- Each screen now copies the picked file with `keepLocalCopy({ destination: 'cachesDirectory' })`
  before using it. The picked uri (Android `content://`, an iOS import-mode file) is only
  guaranteed while the picker session lasts, and Documents uploads only after the user chooses a
  category in a follow-up alert.
- A failed copy is logged with a static context (`DocumentListScreen: keepLocalCopy`, `GuestImportScreen:
keepLocalCopy`), the user sees the existing error, and nothing is uploaded or parsed.
- A file with no name is still rejected before anything is copied.
- **Guest CSV import now accepts CSV files** (`types.csv` as well as `types.plainText`). Android
  reports a `.csv` file as `text/csv` or `text/comma-separated-values`, which the plain-text-only
  filter greyed out. Every file selectable before is still selectable.

**`react-native-fs` 2.20 → `@dr.pogodin/react-native-fs` 2.41.0** (the maintained TurboModule
fork). `readFile(localUri, 'utf8')` is unchanged: the fork strips `file://` and reads through the
Android content resolver. The CSV content is never logged, and a test pins that.

**`react-native-html-to-pdf` 0.12 → 1.3.0.** The named `generatePDF` takes the same `{ html,
fileName, directory }` as 0.12's default `.convert`, and a new test pins the options. PDF export
stays Android-only (`isPDFExportAvailable`), as before. The comment that blamed this on a
`react-native.config.js` exclusion was stale: no such exclusion exists. Enabling iOS is a product
decision for after the Mac checkpoint has verified it.

**`react-native-geolocation-service` → `@react-native-community/geolocation` 3.4.0.**

- `util/geolocation.ts` is the only entry point. It configures the library once at load, with
  `skipPermissionRequests: true` (the app asks itself) and `locationProvider: 'playServices'` (the
  fused provider the old library used).
- `HouseSearchScreen`, which called community geolocation directly with its defaults, now goes
  through it, and so does `rats-search-bar`'s `navigator.geolocation` for Google Places.
- **Options are explicit:** `enableHighAccuracy: false` and `maximumAge: Infinity`, the old
  library's defaults; the new library's iOS default reads no cached position.
- **Timeout:** the one exception is `timeout`, set to the new library's 10 minutes instead of the
  old "never". An infinite value becomes an infinite native timer on iOS, and for an interactive
  screen ten minutes is no different.
- The root `googlePlayServicesVersion` ext went with the old package.

**Tests.** New cases:

- picker cancel, a nameless file, a failed copy, a successful copy and upload;
- CSV types, UTF-8 read of the local copy, content never logged, a failed copy on import;
- `generatePDF` options and the iOS refusal;
- the geolocation configuration and options.

Existing cases are kept, their mocks moved to the new packages. The picker mock uses the library's
real `errorCodes` / `isErrorWithCode`, loaded by path, because the package root loads the
TurboModule.

### Task 7: react-native-permissions 5

3.10 → 5.6.3. The JS API the app uses (the default export's `check` / `request`, `PERMISSIONS`,
`RESULTS`) is unchanged; `util/__tests__/permissions.test.ts` (31 cases) already pins every call
per platform and passes unchanged.

- **iOS permission handlers:** v5 configures them in the Podfile instead of `package.json`, so
  `reactNativePermissionsIOS` and the `react-native setup-ios-permissions` step of `postinstall` are
  removed. `postinstall` is now `patch-package && pod-install`.
- **Podfile lines for Task 13**, the same eight permissions:

  ```ruby
  def node_require(script)
    # Resolve script with node to allow for hoisting
    require Pod::Executable.execute_command('node', ['-p',
      "require.resolve('#{script}', {paths: [process.argv[1]]})", __dir__]).strip
  end
  node_require('react-native/scripts/react_native_pods.rb')
  node_require('react-native-permissions/scripts/setup.rb')
  setup_permissions(['Camera', 'LocationAccuracy', 'LocationAlways', 'LocationWhenInUse',
                     'Motion', 'Notifications', 'PhotoLibrary', 'PhotoLibraryAddOnly'])
  ```

### Task 8: rats-checkbox in JS (brought forward into the Task 4 CI loop)

`@react-native-community/checkbox` 0.5.20 is removed: its Android module does not configure on
AGP 9, and 0.6.0's codegen points at a missing directory. `RatsCheckBox` is reimplemented with
`Pressable` and the Material `check-box` / `check-box-outline-blank` glyphs.

- **Look:** 24-point glyphs, the size of the native Android box with its touch area, plus an
  8-point `hitSlop`. Checked uses the theme's primary colour, unchecked dark grey, disabled medium
  grey.
- **Accessibility:** the control reports `accessibilityRole="checkbox"` and
  `accessibilityState={{ checked, disabled }}` on the `testID`'d element, which is what the SignUp
  test reads.
- **Formik fix (owner decision).** Inside a `Field`, a tap now calls `form.setFieldValue(name,
!value)`. The native checkbox passed a bare boolean to Formik's `field.onChange(name)`, which
  threw. With this fix the SignUp terms of service can be accepted again. Without Formik,
  `onValueChange(!value)` is called as before.
- **`disabled` is honoured** (§4, item 2).
- **Tests:** the Task 2 behaviour cases are kept one for one, now driven by role and
  `accessibilityState` rather than the removed native mock. The Formik case and the `disabled` case
  now pin the fixed behaviour. The mock in `rats-checkbox.test.tsx` and the ambient module
  declaration are removed.

### Task 9: RNFirebase 25.1.0 (both APIs) and the modular setup

Split into two commits (a deviation from the plan's one): the first, which is unit-green, and the
JS-SDK integration harness (Step 3, "Part 2" below). The original session's in-progress Task 9 work
was never committed and was redone from the plan.

- **Versions:** all seven RNFirebase packages at exactly 25.1.0; `firebase` 12.17.1 as a
  devDependency (the version RNFirebase 26 pins); `@firebase/rules-unit-testing` stays 5.0.2.
  25.1.0 nests its own `firebase` 12.15.0 under `@react-native-firebase/app`; it dedupes at 26.4.1.
- **Lockfile dedupe:** incremental installs left stale hoisted `@firebase/app`,
  `@firebase/app-compat` and `@firebase/storage-compat` copies that `firebase` 12.17.1 does not use,
  so compat storage registered on the wrong app and the storage rules suite failed
  (`getApp(...).storage is not a function`). `npm dedupe` fixed it, changing only `@firebase/*`
  packages.
- **The 15 bump errors, as measured:**
  - **`.exists` → `.exists()` at all 15 sites**, the 6 `TS2774` reads and the 9 silent negations.
    `grep -rnE '\.exists\b[^(]|\.exists$' src` now hits only `src/integration/`, which moves to the
    JS SDK in Step 3. The Task 2 op-log tests pin the not-found branches and pass unchanged.
  - **Callables typed generically:** `getStripeAccountStatus` (a `StripeAccountStatusResponse` with
    the optional fields the screen already defaulted), `connectStripeAccount` (`{ url }`), and
    `callHttpsFunction<ResponseData>` (`findMeetings` → `RatsMeeting[]`).
  - **`users.tsx`:** `EmailAuthProvider` is the package's named export; the `@react-native-firebase/app`
    default import is gone.
  - **`firebase-setup.ts`:** the `Firebase*Types` re-exports are `export type`.
- **`firebase-setup.ts` on the modular API:** `getAuth()`, `getMessaging()`, `getStorage()` and
  `getFunctions()`; `initializeFirestore(getApp(), { ignoreUndefinedProperties: true })` with a
  `logException(e, 'firebase-setup: initializeFirestore')` catch, then `getFirestore()`. Verified in
  25.1.0's source: `settings()` stores `ignoreUndefinedProperties` before its first `await`, and both
  calls return the same instance. Exports are intersections (`Firestore &
FirebaseFirestoreTypes.Module`, …); the ratchet stays at 125.
- **`connectToEmulators({ host, ports, instances })`** calls `connect*Emulator` on the instances
  `firebase-setup` built, after `initializeFirestore`. The fail-closed probes are unchanged.
- **Shared refs:** `houseCollection`, `userCollection`, `adminCollection`, `guestCollection`,
  `archiveCollection` (`CollectionReference & FirebaseFirestoreTypes.CollectionReference`) and
  `paywallConfigRef` (the `DocumentReference` pair). Task 10 Step 0's inventory may add more.
- **`crud.tsx` on the modular API**, signature unchanged (callers pass namespaced-typed refs until
  their group moves; a single cast bridges the type families). Pinned by the new
  `crud.oplog.test.ts`, written and passing on the namespaced code first.
- **Dead code removed:** `services/notifications/handler.ts` and `service.ts` (no references;
  `handler.ts` imported `FirebaseMessagingTypes`) and the orphan `src/integration/setup.ts`.
- **Mocks:**
  - The global `@react-native-firebase/firestore` mock in `jest.setup.js` now carries the modular
    functions too, via `__mocks__/firebase-modular/namespaced-adapter.js`: `getDoc(doc(col, id))`
    calls `col.doc(id).get()` on whatever namespaced-shaped ref a suite passed. Suites with
    hand-rolled refs (for example `crud.test.ts`, 32 cases) keep their assertions unchanged as their
    services move. It goes in Task 10f.
  - The dual-shape mocks' `connect*Emulator` and `initializeFirestore` are now `jest.fn` spies.
- **Tests:**
  - **Snapshot mocks:** `exists: <value>` became `exists: () => <value>` in 9 suites and the two
    shared mocks; cases and expected values are unchanged.
  - **Config suites:** `firebase-setup.test.ts` and `firebase-emulator.test.ts` load the dual-shape
    modular mocks and assert `connect*Emulator(instance, …)` in place of `useEmulator(…)`, with the
    same hosts and ports and every case kept. New cases cover the Firestore settings, the
    same-instance emulator wiring and its order, the logged initialization failure, and
    `callHttpsFunction`.
  - **Results:** unit 348 suites, 5428 passed, 2 todo; ratchet 125 / 125; rules 27 suites, 591 / 591.

#### Part 2: the JS-SDK integration harness

- **Client:** `src/integration/rnfb-to-web.ts` is the Firebase JS SDK 12.17.1 on the emulators,
  mapped (in `jest.config.integration.js`) over `@react-native-firebase/{app,auth,firestore,functions,storage}`
  and `firebase-setup`. Settings, then `connect*Emulator`, as in `firebase-setup.ts`. Shims:
  - Firestore operations reject with RNFirebase's `firestore/<code>` codes (`activity.ts` retries
    on `firestore/permission-denied`). The SDK's rejections are not `instanceof FirestoreError`,
    so the shim matches on the unprefixed code.
  - `putFile(ref, path, metadata)` uploads a local file.
  - Messaging keeps the unit mock (no JS SDK equivalent).
- **Guards** (`emulator-env.ts`, used by the client and Admin): the project must be `demo-…` and
  every `*_EMULATOR_HOST` must be `127.0.0.1`; Firestore and Auth must be running.
- **Environment:** `testEnvironment: 'node'` with `node` export conditions. The preset's
  environment selects the `react-native` condition, which loads the SDK's React Native builds.
- **Setup:** `setup.integration.ts` loads `jest.setup.js` and releases its five RNFirebase mocks
  with `jest.dontMock` (`unmock` is hoisted above the `require` and loses).
- **Admin** (`firebase-admin-setup.ts`): `adminDb` and `adminAuth`, for seeding, cleanup and direct
  checks only. Its project is now the emulator's (`demo-test`); it was `rats-v2-test`.
- **Actors** (`actors.ts`): `signInAs(uid, claims)` mints an Admin custom token with house-role
  claims (`{ admin: { [houseId]: true } }`) and signs the client in through the Auth emulator.
  Every suite runs each service call as the user the call names.
- **Suites:** seeding, cleanup and direct reads move to `adminDb`, and each suite seeds the guest
  docs the rules dereference. Test inputs changed only where the rules require it:
  - `activity.integration`: the two cases where `user-1` disputed its own logged activity now
    dispute as peer resident `peer-1`. The owner rule forbids self-disputes; the case passed only
    because Admin bypassed the rules. Assertions are unchanged.
  - `meetings.integration`: the fixture carries `houseId` (the meetings rules require it on every
    client write; `RatsMeeting` doesn't declare it).
- **New `harness.integration.test.ts`** (7): the three guards, the shared Firestore instance, a
  rules-allowed read, a rules-denied read with `firestore/permission-denied`, and
  `ignoreUndefinedProperties`.
- **`src/types/modules.d.ts`:** removed the stale `firebase/storage` stub (it predates the
  installed SDK and hid its types). The storage rules suite still typechecks and passes.
- **Results:** integration 7 suites, 41 tests: 7 pass (the harness), 34 fail as the plan expects
  (namespaced services on the JS SDK: `firestore.collection is not a function`, `FieldValue` of
  undefined). Unit, ratchet (125 / 125) and rules (591 / 591) unchanged.
- **Pre-existing problems the rules expose** (not fixed here; reported to the owner):
  - `getActivities` / `getActivitiesPage` query `activities` by `guestId` without `houseId`. The
    read rule checks `resource.data.houseId`, so the emulator denies that list query for house
    admins and residents alike (measured; the same query with a `houseId` filter is allowed).
  - The app's meeting create (`NewMeeting.tsx` → `addMeeting`) sends no `houseId`, which the
    meetings rules require.

### Merge of main after #164 (before Task 10)

#164 (`fix(regroup-mobile)`, merged to main) fixed two production bugs that Task 9's rules-enforced
harness exposed: `getActivities` / `getActivitiesPage` now take a required `houseId` and filter on
it, and new meetings carry `houseId`. Merging main brought:

- **A forced change to a Task 2 op-log file.** `activity.oplog.test.ts` was to stay byte-identical
  through Task 10, but #164 changed the service contract it pins. Its three `getActivities` /
  `getActivitiesPage` cases now pass `'h1'`, expect the new `['where', 'houseId', '==', 'h1']`
  constraint after the `guestId` one, and slice the constraint list one later. The seeded
  activities, the expected ids and every other constraint are unchanged. From this commit on it is
  byte-identical through Task 10 again, and Task 10b's rewrite must keep the `houseId` filter.
- **Integration targets up by 3** (Appendix A): the `getActivities` cases are no longer denied.
- Results after the merge: unit 349 suites, ratchet 125 / 125, rules 28 suites 610 / 610 (591 plus
  #164's 19), integration 7 / 41 (the harness, as expected before Task 10).

### Task 10: modular call sites

**Step 0 (inventory):** 60 files, equal to the group table less `firebase-setup.ts` (outside `src/`,
added to the union by hand) and `notifications/handler.ts` (deleted in Task 9). No new file.

**Test-mock support (once, used by every group):** the global unit mocks gain modular forms that
delegate to whatever namespaced-shaped mock a suite set up, so suites keep their cases and
assertions as services move: `runTransaction(db, fn)` → `db.runTransaction(fn)` and
`writeBatch(db)` → `db.batch()` (namespaced-adapter), the `FieldValue` helpers
(`serverTimestamp`, `increment`, `arrayUnion`, `arrayRemove`, `deleteField`) on the same `jest.fn`s,
and `httpsCallable(instance, ...args)` → `instance.httpsCallable(...args)`. Rewrites keep the old
path structure (`doc(collection(firestore, 'guests'), id)`, `doc(paymentsCollection, id)`), which
the adapter maps onto exactly the chain a suite mocks.

#### 10a: money

- **Files (8):** `payments.ts`, `paywall.ts`, `subscription.ts`, `treasury.ts`, `oxford/ees.ts`,
  `useSubscriptionGate.ts`, `RentPaymentScreen.tsx` (its `firestore()` default import now uses the
  `firebase-setup` instance, the same default instance), `StripeSettingsScreen.tsx`.
- **Op-log files unchanged:** `payments.oplog`, `payments-callables.oplog`, `treasury.oplog`,
  `ees.oplog`, `useSubscriptionGate.oplog` (each still at the characterization commit) pass.
- **Test changes:** `payment.test.ts` and `autoPay.test.tsx` swap their package mocks for the
  namespaced adapter (`autoPay` looks its collection mock up at call time: imports are hoisted above
  it); cases and expected values unchanged. Added: `autoPay` asserts the `guests/{id}` target, and
  three `StripeSettingsScreen` cases pin each callable's `{ houseId }` payload (review gaps).
- **Independent review (Step 4):** a fresh verifier, given the diff and the domain rules, checked
  every write, transaction, batch, query and callable against RNFirebase 25.1.0's source
  (`doc()`/`collection()` delegate to the namespaced refs, `query()` applies constraints in order,
  `doc(collectionRef)` auto-ids, `increment` is the same `FieldValue`, `httpsCallable` passes no
  options as before). Verdict: no behaviour change; payment status precedence, the `rentOwed`
  increment in cents, EES and financial-record shapes preserved. Its lint findings (two `doc`
  shadows) and test gaps are fixed.
- **Results:** unit 349 suites passing; zero type errors in the group's files and no baseline entries
  for them; ratchet 125 / 125; integration 7 / 41 (target 7).

#### 10b: integrity

- **Files (9 changed; 12 in the group):** `activity.ts`, `dispute.tsx`, `reopenDispute.ts`,
  `guest.tsx`, `guestBatch.ts`, `oxford/votes.ts`, `useLiveHouseDisputes.ts`,
  `activity/useActivities.ts`, `activity/useWeekSummary.ts`. The three `Guest*Summary` screens only
  read `auth.currentUser`, which stays a property: no change.
- **Shapes:** conditional `.where` chains became constraint arrays passed to `query()` in the same
  order; the three `useActivities.ts` builders share one `activityFilters` helper (guest?, house,
  type?, status?, range) and each adds what it added before (the count query: nothing).
  `guestBatch.ts` takes a structural `GuestWriteBatch` (either API family; `house.tsx` still passes
  the namespaced batch until 10c; 10f narrows it). Two type-only `as DocumentData` casts in
  `guest.tsx` (the modular `update` wants an index signature `House` lacks).
- **Op-log files unchanged:** `activity`, `activity-disputes`, `dispute`, `guest`, `reopenDispute`,
  `votes` and `useLiveHouseDisputes` op-logs pass. New `hooks/__tests__/activityQueries.oplog.test.tsx`
  (9) closes the review's gaps (hook constraint order, the count query's lack of ordering and limit,
  week-summary listeners, `subscribeToGuest`, the typed page query); it passes on HEAD's namespaced
  files and on the rewrite.
- **Test changes:** five suites with namespaced-only package mocks (`activity`, `activity-pagination`,
  `activity.stamp`, `reopenDispute`, `oxfordOnboardingMutations`) spread the namespaced adapter plus
  modular helpers returning their existing sentinels; cases and expected values unchanged.
- **Independent review:** every operation traced through RNFirebase 25.1.0's source (constraint
  order, `{source: 'default'}` reads, `doc(collectionRef)` auto-ids, the deprecation marker argument
  ignored by the listener parsers, `httpsCallable` options). Verdict: no behaviour change; the
  dispute owner, reopen, delete-refusal and optimistic-lock (`version`) rules preserved.
- **Results:** unit passing; zero type errors in the group, no baseline entries; ratchet 125 / 125;
  integration **21 / 41 (target 21)**: `weekSummary` 5, `guestWeekTransfer` 5, `activity` 4 (its two
  baseline failures remain), harness 7. `guestCRUD` and `meetings` still fail at load (`house.tsx`,
  `meeting.ts`: 10c, 10d).

#### 10c: people & houses

- **Step 1:** 14 op-log suites (130 tests) for the group, committed on their own (`ee3c9c7c`) and
  passing on the namespaced code first: house (reads, writes, batches, callables), users (Firestore
  writes; auth outcomes, since auth is not in the op log), admin, applications, invitations,
  organization, guestImport, operator-setup, setup-wizard, setup-wizard-photos, applicationQueries,
  oxfordOnboardingMutations. Unchanged through the rewrite and passing.
- **Files (12 changed):** `house.tsx`, `users.tsx`, `admin.tsx`, `applications.ts`, `invitations.ts`,
  `organization.ts`, `guestImport.ts`, `operator-setup.ts`, `setup-wizard.ts`,
  `setup-wizard-photos.ts`, `oxfordOnboardingMutations.ts`, `util/user.ts` and `userSlice.ts`
  (types only). `applicationQueries.ts` only reads `auth.currentUser`: no change.
- **Auth:** `users.tsx` calls the modular functions on `getAuth()` (the same default instance
  `firebase-setup` exports; the unit suites already drive the package's `auth()` object):
  `createUserWithEmailAndPassword`, `signInAnonymously`, `signInWithEmailAndPassword`, `signOut`,
  `sendPasswordResetEmail`, and on `currentUser`, `linkWithCredential`, `getIdTokenResult`,
  `getIdToken`. Optional chaining on `currentUser` became an explicit check with the same result.
  Storage: `getDownloadURL(ref(getStorage(), path))`. Types moved to the modular `UserCredential`,
  `IdTokenResult` and `User`; `userIsAnonymous` takes any `{ email }`; the token's `claims` are cast
  to `HouseRoleClaims` (type-only).
- **Shared refs:** `adminCollection`, `adminArchive`, `orgCollection` keep the dual-API cast (crud
  still takes the namespaced type). `house.tsx` drops the namespaced `firebase` export
  (`arrayUnion` / `arrayRemove()` are modular, the empty `arrayRemove()` kept as it was);
  `guestBatch.ts` narrows to the modular `WriteBatch` now that its one caller passes one.
  Type-only `as DocumentData` casts where the modular `update` wants an index signature.
- **Test-mock support:** the global auth and storage mocks gain modular functions delegating to the
  instance, user or ref they receive (`getAuth`, the sign-in family, `getIdToken`,
  `getIdTokenResult`, `linkWithCredential`; `getStorage`, `ref`, `putFile`, `getDownloadURL`, …),
  and the op-log auth mock gains the three user-scoped functions. Four suites with stub package
  mocks (`HouseConfig`, `HouseSettings`, `OperatorSetupWizard`, `userSlice.setupRecovery`) gain the
  adapter or modular auth functions; `oxfordOnboardingMutations.test`'s modular `serverTimestamp`
  now calls the spy it counts. Cases and expected values unchanged.
- **Results:** unit 364 suites, 5608 passed; zero type errors in the group, no baseline entries;
  ratchet 125 / 125; integration 21 / 41 (target 21).

#### 10d: content

- **Step 1:** 17 op-log suites (180 tests), committed first (`585d3bad`) and passing on the
  namespaced code: message (listeners, cursors), notifications, storage (paths and URLs; storage is
  not in the op log), documents, drug tests, staff notes, complaints, issues, feedback, chore
  rotation, phase advancement, reporting, the Oxford barrel (three suites), Oxford business meetings,
  meetings. Unchanged through the rewrite and passing.
- **Files (15):** every group file. Collections passed to `crud` keep the dual-API cast
  (`notificationCollection`, the meeting, feedback, complaint and issue collections, the chat
  subcollections via a local `CrudCollection` alias). Storage: `ref(getStorage(), path)` with
  `putFile` (metadata unchanged), `getDownloadURL`, `deleteObject`; the unused module-level
  `bucket`/`housesRef` kept (as `ref(getStorage())`, `ref(getStorage(), 'houses')`) so module load
  is unchanged. `staffNotes.ts` keeps its local hand-written `FirebaseFirestoreTypes` stub (no
  package import). Done by a delegated agent under the conventions above; diff reviewed.
- **Test change:** `documents.test.ts`'s storage mock gains modular functions delegating to its own
  spies; cases unchanged.
- **Results:** unit 387 suites, 5859 passed; zero type errors in the group; ratchet 125 / 125;
  integration **35 / 55 (target 35)**: `guestCRUD` 6 and `meetings` 8 now pass under the rules.
  (55 total: Task 9 counted 41 while two suites failed at load.)

#### 10e: auth & UI

- **Step 1:** 6 op-log suites (71 tests), committed first (`fdf55b41`): EnhancedAuthService (two),
  account deletion, Splash, LoginForm's analytics, TwoFactorSetup. Unchanged and passing.
- **Files:** `EnhancedAuthService.ts` and `account.ts` call the modular auth functions on the
  `firebase-setup` instance (`signInWithEmailAndPassword(auth, …)`, `updateProfile(user, …)`,
  `reload`, `reauthenticateWithCredential`, `getIdToken`, `EmailAuthProvider`), with
  `httpsCallable(functions, 'deleteAccount')`; the class's own `signOut`, `signInAnonymously` and
  `sendPasswordResetEmail` statics import the SDK functions under `firebase*` aliases for clarity.
  `Splash.tsx` and `TwoFactorSetup.tsx` use `getMessaging()` / `getAuth()` with the modular
  messaging and auth functions, keeping every call where it was (including Splash's per-render
  `onMessage`, and TwoFactorSetup skipping the link when nobody is signed in). `LoginForm.tsx`:
  `logEvent(getAnalytics(), …)`. Types only: `auth.tsx` (`TokenWithClaims` is now
  `Omit<IdTokenResult, 'claims'> & { claims }`: the modular `claims` is `ParsedToken`), and
  `NewAccount.tsx` drops two unused imports. `SignUp.tsx` reads `auth.currentUser`: no change.
- **Test-mock support:** global mocks gain modular messaging and analytics (and `reload`,
  `reauthenticateWithCredential`, `updateProfile`, `signInWithPhoneNumber` on auth), delegating to
  the instance passed. `account.test` and `Splash.test` add the modular functions over their own
  spies; cases unchanged.
- **Results:** unit 387 suites passing; zero type errors in the group; ratchet 125 / 125;
  integration 35 / 55 (target 35). Repo-wide, the only namespaced reference left is
  `FirebaseFirestore.WhereFilterOp` in `crud.tsx`, for 10f.

#### 10f: RNFirebase 26.4.1

- **Versions:** all seven packages at exactly 26.4.1; `firebase` dedupes to the single 12.17.1 that
  RNFirebase 26 pins (no nested copy any more).
- **`firebase-setup.ts`:** instances are plain modular types. `initializeFirestore` is synchronous
  since 26.0, so the instance comes from it directly; a failure (e.g. already initialized) is still
  logged rather than thrown at import, falling back to `getFirestore()`. The `Firebase*Types`
  re-exports are gone (nothing imported them).
- **Intersections removed** from every shared ref and the crud collections; `crud.tsx` takes the
  modular `CollectionReference`, `DocumentReference`, `DocumentData` and `WhereFilterOp`, so its
  bridging cast is gone. `rnfb-to-web.ts` uses `getMessaging()` (26 has no default exports).
- **Grep:** the plan's repo-wide namespaced-API grep has zero hits outside comments.
- **Tests:** both `initializeFirestore` mocks return the instance synchronously, and the
  initialization-failure case throws instead of rejecting (its assertion, logged and not thrown, is
  unchanged). Twelve suites that reach into the namespaced-shaped `firebase-setup` mock now alias
  that import as `any` (type-only; 26 has no namespaced types to give it); `users.test` gets its
  instance from `getAuth()`. Cases unchanged.
- **Deviation: the namespaced mock surface stays.** The plan removes it here. In practice it is the
  namespaced adapter plus the hand-built namespaced mocks (`__mocks__/firebase-setup.ts` and the
  chains dozens of suites configure); removing it means rewriting that unit-test mock layer, with no
  effect on the app and a large test-change surface. Deferred to a follow-up; the app code itself
  has no namespaced call left, and the ratchet holds.
- **Results:** unit 387 suites, 5859 passed; ratchet 125 / 125; rules 28 suites, 610 / 610;
  integration **35 / 55, the final target**: every baseline pass the rules allow, no new failure.

#### Behaviours pinned as-is (10d, 10e op-logs), for follow-up

Pinned exactly so the migration cannot change them; none is fixed here.

- `deleteNotification` on a missing doc throws a TypeError from `checkId(undefined)`.
- `getFeedback` / `getNotifications` key results by the stored `id` field, not the doc id.
- `getPositiveTestCount` compares a `yyyy-MM-dd` `testDate` with a full ISO cutoff (the cutoff day
  is excluded).
- `getComplianceTrend` throws a generic error without `logException`.
- The Oxford barrel's `createBusinessMeeting` adds neither `createdAt` nor `houseId`, unlike
  `oxford/businessMeetings.ts`; its update adapters write every field given, `houseId` included.
- `deleteStaffNote` on a missing note succeeds; `pinStaffNote` rejects.
- `TwoFactorSetup` reports "2FA Enabled" when nobody is signed in (the link is skipped); it is phone
  linking, not multi-factor.
- `Splash` subscribes `onMessage` in the component body: a new listener every render, never removed
  (Task 11 rewrites this path).
- `EnhancedAuthService` counts rate-limit attempts before validation; `signUpWithEmail` lets an
  empty email or password through to Firebase.

### Task 11: notifications on react-native-notify-kit

- **Packages.** Added `react-native-notify-kit` 10.10.0 (exact; `npm view` on 2026-10-30: `latest`,
  peers `react-native >=0.73`, `expo` optional). It brings `@expo/image-utils` (its Expo config
  plugin's dependency; JS-only, unused by this bare app). Removed `react-native-push-notification`,
  `@react-native-community/push-notification-ios`, `@notifee/react-native`,
  `@types/react-native-push-notification`, and the Task 4 patch
  `patches/react-native-push-notification+8.1.1.patch` (patch-package fails on a patch whose package
  is gone). The `@notifee` entry left `transformIgnorePatterns` in both Jest configs, and the stale
  `gradle.properties` comment about the patch now says it is gone.
- **Wrapper.** `src/services/notifications/` is the only importer (`.eslintrc.js` allowlist entry):
  - `channels.ts`: `ensureNotificationChannels()` creates `default-channel-id` ("General",
    HIGH), the id the server sends on and the rent reminder uses (a second `default` channel
    went unused and was dropped, F-ac2098), in one `createChannels` call, memoized per process
    (a failed call is logged and retried by the next caller); Android only. **This fixes the
    pre-existing bug in spec 5.3:** no live code created a channel, so Android 8+ showed neither
    server pushes nor rent reminders. `index.js` calls it right after `firebase-setup`.
  - `remoteMessage.ts`: `displayRemoteMessage(message)` parses `data.notifee` (the server contract
    in `regroup/functions/src/util/notifications.ts`, unchanged), sets
    `ios.foregroundPresentationOptions` to banner + sound + badge + list, awaits the channels and
    displays. A payload that is not a JSON object is logged as a static `Error` (the `SyntaxError`
    message can quote the payload, so it is never logged) and nothing is shown. `firebase-setup`
    re-exports the `RemoteMessage` type for it.
  - `rentReminder.ts`: same names, same identifier `String(guestNotificationId(guest.id))`, same
    title, body, `data: { screen, guestId }` and channel. Scheduling is `createTriggerNotification`
    with a `TimestampTrigger` at `nextFridayAt9am()` and `alarmManager: { allowWhileIdle: true }`,
    after the channels. iOS schedules only when `getNotificationSettings().authorizationStatus` is
    at least AUTHORIZED (PROVISIONAL included, as the old `alert` check). Cancel is
    `cancelTriggerNotification(id)`. Both now return `Promise<void>`, never reject, and log with a
    static context; call sites (`GuestHome`, `ResidentPayment`, `RentPaymentScreen`) stay
    fire-and-forget. **New:** `android.pressAction: { id: 'default' }`, so tapping the reminder
    opens the app (Notifee does nothing on tap without it; the old library opened the app). Nothing
    routes on `data.screen` yet, as before. Server pushes keep their payload as sent, so a tap on a
    foreground-displayed Android push still does nothing (unchanged; a server-side `pressAction`
    would fix it). _Correction (2026-12-02, S16, #361):_ that holds for upstream Notifee, not for
    `react-native-notify-kit` 10.10.0, which fills in `{ id: 'default', launchActivity: 'default' }`
    when `pressAction` is omitted (since 9.3.0, in its validator and its native layer; only an
    explicit `null` opts out). Server pushes now name it anyway (`functions/src/util/pushMessage.ts`),
    and `remoteMessage.test.ts` checks it through the library's own validator.
- **Splash (recorded behaviour fix).** `onMessage` is registered once in an effect and unsubscribed
  on unmount; before, it ran in the render body, adding a listener every render that was never
  removed, so one foreground push could show several banners. It calls `displayRemoteMessage`.
- **GuestHome** schedules when `rentOwed > 0` and now cancels when `rentOwed <= 0` (spec 5.3: Android
  reminders start firing with this task, a deliberate behaviour change, so a balance settled outside
  the app must not leave one pending). Note, unchanged: an admin viewing a guest's GuestHome
  schedules or cancels on the admin's own device.
- **Existing iOS installs.** Old reminders stay pending under the same identifier. notify-kit's iOS
  one-shot trigger uses the notification id as the `UNNotificationRequest` identifier
  (`ios/NotifeeCore/NotifeeCore.m:1294`, `requestWithIdentifier:notification[@"id"]`), so
  rescheduling replaces the old request. `cancelTriggerNotification(id)` goes to
  `NotifeeApiModule.mm:262` → `NotifeeCore cancelNotification:withNotificationType:Trigger` →
  `cancelRollingNotification` (`NotifeeCore.m:866`), which always adds the plain `notificationId`
  to the identifiers it passes to `removePendingNotificationRequestsWithIdentifiers:`
  (`NotifeeCore.m:902–910`, via `removeRollingPendingRequestsForIds`, `NotifeeCore.m:333–336`), so
  a request the old library scheduled is removed too (react-native-notify-kit 10.10.0 tarball).
- **firebase.json.** `regroup/mobile/firebase.json` and `regroup/mobile/firebase/firebase.json` both
  get `"react-native": { "messaging_ios_foreground_presentation_options": ["badge", "sound",
"banner", "list"] }` (RNFirebase's iOS `ios_config.sh` reads the first `firebase.json` within
  depth 2, which can be the emulator config). Nothing else in either file changed. The Firebase CLI
  ignores the `react-native` key (RNFirebase documents it in the same file).
- **Android manifest: merged from notify-kit's library manifest, decided one by one.** The app's
  `AndroidManifest.xml` records the removals with `tools:node="remove"`.

  | Item                                                                                                                                            | Decision                           | Why                                                                                                                                                                                                                                                                                                            | Play Console impact                                                                                                                              |
  | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `POST_NOTIFICATIONS`                                                                                                                            | keep (the app already declares it) | Android 13+ shows nothing without it; RNFirebase `requestPermission` in Splash asks for it                                                                                                                                                                                                                     | runtime permission, no declaration                                                                                                               |
  | `SCHEDULE_EXACT_ALARM`                                                                                                                          | **remove**                         | `allowWhileIdle` maps to `SET_EXACT_AND_ALLOW_WHILE_IDLE`; without the permission, Android 12+ falls back to `setAndAllowWhileIdle` (`NotifeeAlarmManager.java:270–277`) and API 24–30 stay exact (no permission needed). A Friday 9am reminder does not need minute precision. `USE_EXACT_ALARM` is not added | no exact-alarm special access to justify; avoids the alarm-permission policy review (`USE_EXACT_ALARM` is restricted to alarm and calendar apps) |
  | `AlarmPermissionBroadcastReceiver` (exported)                                                                                                   | **remove**                         | only reacts to `SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`, which cannot occur without the permission                                                                                                                                                                                                      | one fewer exported component                                                                                                                     |
  | `FOREGROUND_SERVICE`                                                                                                                            | **remove**                         | the app shows no foreground-service notification (`asForegroundService` / `registerForegroundService` unused)                                                                                                                                                                                                  | no foreground-service declaration needed (targetSdk 34+ requires one per declared service type)                                                  |
  | `ForegroundService` service, `ForegroundServiceRunLimitReceiver`                                                                                | **remove**                         | only used by foreground-service notifications (the receiver is scheduled only from `ForegroundService`)                                                                                                                                                                                                        | as above                                                                                                                                         |
  | `ACCESS_NOTIFICATION_POLICY`                                                                                                                    | **remove**                         | Do Not Disturb access, merged only for a Xiaomi heads-up workaround the app does not use                                                                                                                                                                                                                       | one fewer permission in the store listing                                                                                                        |
  | `FullScreenNotificationActivity` (shows when locked, turns the screen on)                                                                       | **remove**                         | used only for `fullScreenAction` (`NotificationManager.java:425–436`), which the app never sets; `USE_FULL_SCREEN_INTENT` is not declared by the library or the app                                                                                                                                            | no full-screen-intent declaration (required for Android 14+ apps that hold `USE_FULL_SCREEN_INTENT`)                                             |
  | `RECEIVE_BOOT_COMPLETED` + `RebootBroadcastReceiver`                                                                                            | keep                               | AlarmManager alarms are cleared on reboot; this reschedules a reminder set up to 7 days ahead                                                                                                                                                                                                                  | normal permission, no declaration                                                                                                                |
  | `WAKE_LOCK`, `VIBRATE`, `ACCESS_NETWORK_STATE`, `INTERNET`                                                                                      | keep                               | used by the alarm receiver and notification display; already merged by other libraries                                                                                                                                                                                                                         | normal permissions, no declaration                                                                                                               |
  | `NotificationReceiverActivity` (exported), `ReceiverService`, `NotificationAlarmReceiver`, `BlockStateBroadcastReceiver`, `NotifeeInitProvider` | keep                               | taps (`pressAction`), trigger delivery and channel-block events                                                                                                                                                                                                                                                | none                                                                                                                                             |

  There were no push-notification receivers or services in the app manifest to drop (Task 4 had
  already left them out), and `ShortcutBadger` went with `react-native-push-notification`. The merged
  manifest was **not** built here: this machine has no Android SDK for compileSdk 37 (only
  platforms 34 and 35), so CI's Android build on the push is the check
  (`./gradlew :app:processDebugMainManifest`). **Resolved** after Task 15 by a local Android
  build: the merged debug manifest has none of the removed permissions (see "First Android
  build and emulator run").

- **iOS native.** In this commit `ios/rats/AppDelegate.mm` drops the `RNCPushNotificationIOS.h`
  import and the four methods that only forwarded to it (`didRegisterForRemoteNotifications…`,
  `didReceiveRemoteNotification:fetchCompletionHandler:`, `didFailToRegister…`,
  `didReceiveNotificationResponse:`), so the iOS sources no longer reference the removed pod:
  RNFirebase messaging's app-delegate swizzling keeps APNs registration and delivery. Left for
  Task 13 (which rewrites the AppDelegate): the `UNUserNotificationCenter` delegate assignment and
  protocol and `willPresentNotification`, after which notify-kit owns presentation of what it
  displays and forwards other pushes to RNFirebase, whose delegate presents `notification` pushes
  per firebase.json (done in Task 13). `Podfile.lock` loses `RNCPushNotificationIOS` and `RNNotifee` and gains
  notify-kit's pods at the next `pod install`; the `Podfile` names none of them.
- **Tests (cases kept; counts are `it(`/`test(` lines, the gate's measure).**
  - `rentReminder.test.ts` 14 → 23: the `react-native-push-notification` mock became the notify-kit
    mock (plus mocks of `ensureNotificationChannels` and `logException`); every case kept, made
    async, asserting on `createTriggerNotification` / `cancelTriggerNotification` (two titles name
    the new calls). Added: schedules after the channels, the four iOS permission states plus
    "Android does not check", and three native-rejection cases (logged once, resolves, logged
    arguments contain no title, body or guest).
  - New `channels.test.ts` (5) and `remoteMessage.test.ts` (6).
  - `Splash.test.tsx` 27 → 29: one listener across re-renders, removed on unmount (the first fails
    on the old code).
  - `Splash.oplog.test.tsx` 12 → 12: the `@notifee/react-native` mock (which the 5.2 audit missed;
    the file was written in Task 10) became a notify-kit mock recording `displayNotification`. In
    "displays a foreground message that carries a notifee payload" the expected display gains the
    iOS presentation options that `displayRemoteMessage` adds; the case's intent (shown with a
    payload, not without) is unchanged. Nothing it pins depended on the per-render subscription: it
    captures the last registered callback, which is now the only one.
  - `GuestHome.test.tsx` 31 → 33: the push-notification mock became the notify-kit mock; added
    "cancels the reminder when rentOwed drops to 0" (fails on the old code) and "does not cancel
    while rent is owed".
  - `ResidentPayment.test.tsx` 27 → 27: mock swap only.
  - `appEntry.test.tsx` 2 → 3: `index.js` creates the channels once, after `firebase-setup`.
  - `jest.setup.js`: the three old mocks became
    `jest.mock('react-native-notify-kit', () => require('react-native-notify-kit/jest-mock'))`, the
    library's own mock, whose enums are the real ones from its dist types (`AuthorizationStatus`
    with `PROVISIONAL`, `AndroidImportance`, `TriggerType`, `AlarmType`).
- **Results:** unit 389 suites, 5884 passed (+2 suites, +25 cases); ratchet 125 / 125; ESLint on the
  changed files 22 → 20 errors (the two removed are Splash's unused `onMessage` and `res`; none
  new, the new files are clean); `verify-diff.sh` (working tree vs HEAD) passes.

### Task 12: Sentry 8 and Hermes in the iOS bundle phases

- **Bundle phase:** bundles through Sentry 8.33.0's `scripts/sentry-xcode.sh` over RN 0.88's
  `react-native-xcode.sh` (it uploads the bundle and source map, collects modules, and skips the
  upload for Debug configurations). The source map now goes through `SOURCEMAP_FILE`
  (`$DERIVED_FILE_DIR/main.jsbundle.map`), which RN 0.88 composes with the Hermes bytecode map;
  `--sourcemap-output` left `EXTRA_PACKAGER_ARGS`, `--reset-cache` stayed. Unchanged: the
  `sentry.properties` guard, the E2E skip, `SENTRY_DISABLE_AUTO_UPLOAD`, `BUNDLER_ENV` and the
  stale-bundle removal (RN 0.88's script now has `set -e`; kept as a guard, comment updated).
- **dSYM phase:** uploads through Sentry 8's `scripts/sentry-xcode-debug-files.sh` (which honours
  `SENTRY_INCLUDE_NATIVE_SOURCES` and skips Debug), after the same E2E, disable and
  `sentry.properties` guards.
- **Checks:** the pbxproj parses with the npm `xcode` package, and both phase scripts pass `bash -n`.
- **Not done here, for the owner:**
  - **Debug IDs:** `metro.config.js` does not use `@sentry/react-native/metro`'s serializer, so
    bundles carry no debug ID and Sentry matches source maps by release and dist. The spec keeps
    `metro.config.js` "unchanged in shape"; wrapping it with `withSentryConfig` is the one-line
    change if debug-ID matching is wanted.
  - **Hermes is still off on iOS** (`:hermes_enabled => false` in the Podfile): the composed map
    applies once Task 13 enables it; until then the phase uploads the plain JSC map. (Done in Task 13: Hermes is on, and the E2EEmulator build ships Hermes bytecode.)
  - **Leftover CocoaPods phases:** `[CP-User] [RNFB] Crashlytics Configuration` and the
    FirebaseCrashlytics run phase come from the stale `Podfile.lock` (Crashlytics was removed);
    they went at Task 13's `pod install` (confirmed gone from the pbxproj).

### Task 13: iOS project

- **Deviation: `@stripe/stripe-react-native` 0.84.0 → 0.83.0 (owner decision).**
  - **Why:** 0.84.0's podspec resolves stripe-ios 26.15.1 only through Swift Package Manager.
    `$StripeDisableSPM = true` now raises, and 26.15.1 is not on CocoaPods trunk. Its
    `verify_dynamic_linkage!` also fails `pod install` unless the pod is a dynamic framework, which
    RNFirebase 26's static linkage with CocoaPods Firebase (`$RNFirebaseDisableSPM`) rules out.
  - **Fix:** 0.83.0 still honours `$StripeDisableSPM` and installs the stripe-ios 26.15.0 pods.
    Installed with `npm install --ignore-scripts --save-exact @stripe/stripe-react-native@0.83.0`;
    `package.json` and `package-lock.json` change only for it.
  - **JS API check** (published tarballs, 0.83.0 vs 0.84.0): the files the app uses are
    byte-identical in both. Those are `StripeProvider.tsx`, `hooks/usePaymentSheet.tsx` and
    `types/PaymentSheet.ts`, behind the app's `StripeProvider` in `App.tsx` and
    `usePaymentSheet` / `initPaymentSheet({ merchantDisplayName, paymentIntentClientSecret })` /
    `presentPaymentSheet` in `ResidentPayment` and `RentPaymentScreen`. The other source
    differences are the Checkout private preview (0.84 drops its exports), Connect and
    plugin code, none of it imported by the app. Native-side, 0.84's only Android change is
    PaymentSheet callback handling for `intentConfiguration` (deferred intents), which the app
    does not use.
  - **Android:** 0.83.0 declares stripe-android 23.24.0 (was 23.25.1) with the same
    `StripeSdk_kotlinVersion` 2.2.21, so the root `kotlinVersion` still matches. The app pins no
    `stripeVersion` (removed in Task 4); only the comments in `android/build.gradle` change. Not
    built here (no compileSdk 37 SDK on this machine): CI's Android build is the check.
    **Resolved** after Task 15: the local Android build resolves `com.stripe:stripe-android:23.24.0`.
  - **Tests:** the jest mock is unchanged; the full suite stays green.
- **Podfile.**
  - The `node_require` helper loads `react_native_pods.rb` and `react-native-permissions/scripts/setup.rb`.
  - `setup_permissions` lists the eight Task 7 permissions.
  - `platform :ios, min_ios_version_supported`, with `$RNFirebaseAsStaticFramework`,
    `$RNFirebaseDisableSPM` and `$StripeDisableSPM = true`.
  - `use_react_native!` passes neither `:hermes_enabled` nor `:fabric_enabled`: Hermes and the New
    Architecture are RN 0.88's only modes.
  - Removed:
    - Flipper (`FlipperConfiguration` no longer exists);
    - `get_default_flags`;
    - `__apply_Xcode_12_5_M1_post_install_workaround`;
    - the Folly header paths;
    - the Yoga `-Wno-deprecated-literal-operator` flag;
    - `SexyTooltip`.
  - The deployment target is 15.1.
  - Kept:
    - BoringSSL-GRPC;
    - the HtmlToPdf header path (still decided at the checkpoint);
    - `SWIFT_VERSION`;
    - `CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES`;
    - the E2E configuration mapping;
    - static linkage.
  - **New:** a header search path for `react-native-date-picker`. 5.0.13, the latest, imports React
    headers unqualified (`"RCTConvert.h"`, `"RCTView.h"`, …). With RN 0.88's prebuilt core
    (`RCT_USE_PREBUILT_RNCORE`, the default), those exist only inside `React.framework`, so the pod
    gets `$(PODS_XCFRAMEWORKS_BUILD_DIR)/React-Core-prebuilt/React.framework/Headers`. Without
    it, the pod fails with `'RCTComponent.h' file not found`.
- **`project.pbxproj`.**
  - The app's project-level `OTHER_CPLUSPLUSFLAGS` gain `-DFOLLY_CFG_NO_COROUTINES=1` and
    `-DFOLLY_HAVE_CLOCK_GETTIME=1` in all four configurations, as in the RN template. The 0.72
    flags keep `-DFOLLY_NO_CONFIG`, so without them `AppDelegate.mm` fails in
    `folly/Expected.h` with `'folly/coro/Coroutine.h' file not found`.
  - The icon `.ttf` references are dropped (below).
  - `pod install` rewrote the RN user-project settings: c++20, `-DRCT_REMOVE_LEGACY_ARCH=1`,
    `USE_HERMES`, header paths and `PODFILE_DIR`.
  - **The stale `[CP-User] [RNFB] Crashlytics Configuration` and FirebaseCrashlytics phases are
    gone.** The only "Crashlytics" left is the `FirebaseCrashlyticsCollectionEnabled` key inside
    the RNFB Core Configuration script.
- **Bundle phase fix (Task 12's phase).** RN 0.88's `with-environment.sh` runs its argument as a
  single quoted word (`"$1"`). The Task 12 phase passed `"env -u E2E_VARIANT …/react-native-xcode.sh"`,
  so the Debug build failed with `with-environment.sh: line 52: env -u E2E_VARIANT
../node_modules/react-native/scripts/react-native-xcode.sh: No such file or directory`. The phase
  now writes the same command line to `$DERIVED_FILE_DIR/rats-bundle-command.sh`:

  - `exec $BUNDLER_ENV [/bin/sh …/sentry-xcode.sh] …/react-native-xcode.sh`.

  `with-environment.sh` runs that script after sourcing `.xcode.env*`. The `sentry.properties`
  guard, the E2E skip, `SENTRY_DISABLE_AUTO_UPLOAD`, `BUNDLER_ENV`, `--reset-cache` and the
  stale-bundle removal are unchanged.

- **AppDelegate / SceneDelegate** (`AppDelegate.h` / `.mm`, one Objective-C++ file, so no new
  files in the Xcode project).
  - `AppDelegate : UIResponder <UIApplicationDelegate>` has `window`, `reactNativeFactory`, a strong
    `reactNativeDelegate` (the factory's delegate is weak) and `reactNativeStarted`.
  - `didFinishLaunching` keeps `[FIRApp configure]` and the IS_E2E_TEST → `NSUserDefaults` bridge.
    It creates `RatsReactNativeDelegate` (`RCTDefaultReactNativeFactoryDelegate`) with
    `dependencyProvider = [RCTAppDependencyProvider new]`, then the factory.
  - `bundleURL` points Debug at Metro's `index` and everything else at `main.jsbundle`.
    `sourceURLForBridge:` returns it too.
  - Headers come from `<React-RCTAppDelegate/…>`. With static frameworks and the prebuilt core,
    that is the path that compiles; the `__has_include` fallbacks are gone.
  - **Task 11 follow-up done:** the `UNUserNotificationCenterDelegate` protocol, the
    `center.delegate` assignment and `willPresentNotification` are removed.
  - On first connection, `SceneDelegate` creates the window, sets `appDelegate.window`, and calls
    `startReactNativeWithModuleName:@"rats" inWindow:connectionOptions:`.
  - On reconnect, it detaches the root view controller from the old window first. It then creates
    and assigns the new window, attaches the controller, and forwards the connection options' URLs
    and activities to `+[RCTLinkingManager scene:…]`.
  - `openURLContexts` skips URLs that `[[FIRAuth auth] canHandleURL:]` claims; phone auth is
    reachable through the `TwoFactorSetup` route.
  - A cold-start notification tap is no longer copied into React Native's launch options. RN 0.88's
    converter carries the first URL and activity only. Nothing in the app read it: RNFirebase takes
    initial notifications from its own delegate.
- **Icon fonts.**
  - `npx rnvi-update-plist package.json ios/rats/Info.plist` found its five fonts listed and
    changed nothing. It is not hoisted, so it runs from the nested
    `@react-native-vector-icons/*/node_modules/.bin`.
  - The 11 `UIAppFonts` entries no v14 pod provides were removed by hand: AntDesign … Zocial and
    Fontisto. Quicksand, Oswald and Roboto stay.
  - The 16 icon `.ttf` copies in `ios/` and their 32 pbxproj lines (file references and group
    children) are deleted.
  - The E2EEmulator app bundle carries FontAwesome5\_{Brands,Regular,Solid}, Ionicons and
    MaterialIcons from the pods.
- **Info.plist, as `pod install` left it:** the only semantic changes are those 11 fonts and RN's
  `RCTNewArchEnabled = true`. The keys are reordered.
- **Static checks.**
  - `plutil -lint` passes on `Info.plist`, and the pbxproj parses with the npm `xcode` package.
  - In `ios/rats` and the Podfile, `RNCPushNotificationIOS`, `hermes_enabled` and
    `willPresentNotification` have zero matches.
  - `RCTAppDelegate` matches only the `React-RCTAppDelegate/` header path.
  - The `startReactNativeWithModuleName:@"rats" inWindow:` call with `connectionOptions:`,
    `reactNativeDelegate`, `reactNativeStarted` and `RCTReactNativeFactory alloc` are present.
- **`pod install --repo-update`** (CocoaPods 1.17.0, Xcode 27.2; plain, because the Gemfile pins
  Ruby 3.2.2 and the machine has 4.0.6): succeeds after the stale 0.72 `Podfile.lock` was deleted.
  The old lock pinned `Firebase/Messaging (= 10.7.0)`.
  - 155 pods: Firebase 12.19.3, Stripe 26.15.0, Hermes 260318099.0.5.
  - Notices: FirebaseCore's CocoaPods deprecation (no releases after October 2026), and script
    phases added by `React-Core-prebuilt`, `ReactNativeDependencies` and `hermes-engine`.
  - The new `Podfile.lock` is kept. `ios/Pods/`, `ios/build/` and `ios/.xcode.env.local` are
    gitignored.
- **Builds** (`xcodebuild -workspace rats.xcworkspace -scheme <scheme> -configuration <config> -sdk
iphonesimulator -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO`):
  - **`react-native-keyboard-manager` cannot build on RN 0.88.** Its `RCTBaseTextInputView.h` is
    gone with the legacy architecture, so the full app does not link (`ld: framework
'ReactNativeKeyboardManager' not found`) until Task 15 removes it. Every other target compiles.
  - To get past it, the builds below ran with a **temporary**
    `'react-native-keyboard-manager': { platforms: { ios: null } }` in `react-native.config.js`
    and a `pod install`. Both were then reverted, and the `Podfile.lock` after the revert is
    identical to the one before.
  - **Debug** (`rats`): BUILD SUCCEEDED (compile, link, bundle phase).
  - **Release** (`rats`, `SENTRY_DISABLE_AUTO_UPLOAD=true`): compiles and links, then the **release
    guard refuses** as designed. It wants `STRIPE_PUBLISHABLE_KEY` to be a `pk_live_` key and the
    production Firebase config, which this machine does not have. The bundle phase runs after the
    guard, so it did not run here.
  - **E2EEmulator** (`rats-e2e-emulator`, a Release-mapped configuration): BUILD SUCCEEDED.
    - The bundle phase ran its "plain RN bundle" branch, with `BUNDLER_ENV` `E2E_VARIANT=emulator`.
    - `main.jsbundle` is Hermes bytecode (`file`: "Hermes JavaScript").
    - The Sentry upload and debug-files phases skipped for the E2E configuration.
    - The RNFB log names `firebase/firebase.json`, which has the `react-native` block (Task 11).
  - Not exercised here: `sentry-xcode.sh` itself, which needs `sentry.properties`.
- **JS and tests:** no source or test changes. Unit tests: 389 suites, 5884 passed (2 todo), 10
  snapshots. Ratchet 125 / 125.
- **For the Mac checkpoint, beyond its list:**
  - A full app build needs Task 15 (keyboard-manager removal) first.
  - A Release build with real keys runs the Sentry 8 phase with Hermes source-map composition.
  - The HtmlToPdf header path.
  - Device checks:
    - cold and warm URLs and universal links, and scene reconnect;
    - the phone-auth reCAPTCHA redirect;
    - foreground `notification` pushes, now shown by RNFirebase per `firebase.json`;
    - the date-picker modal;
    - icon glyphs;
    - Hermes Intl and DST;
    - the Stripe PaymentSheet on stripe-ios 26.15.0 and stripe-android 23.24.0.

### Task 14: Android edge-to-edge insets

targetSdk 36 with `edgeToEdgeEnabled` draws the app under a transparent status bar and navigation
bar on every Android level, so `adjustResize` and the opaque bars no longer keep content clear.

**Audit (pinned top and bottom elements).**

| Element                                                                                                                                                    | Before                                                                | After                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `IOSStatusBar` (App.tsx root, the app-wide top spacer; every navigator hides the native header)                                                            | 0 high on Android                                                     | Android reserves `useSafeAreaInsets().top`; iOS keeps `window.height / 22`            |
| Bottom tab bar (`MainNavigator`)                                                                                                                           | React Navigation's default bar                                        | Unchanged: it pads itself by `insets.bottom` and no `tabBarStyle.height` overrides it |
| Wizard Back/Next (`SetupButtons`) and the CTA footers (RentPayment, StripeSettings, AssignGuest, NewMeeting, NewAccount, Complaints, OrgSetup, DirectChat) | bottom-edge safe-area `SafeAreaView`                                  | Unchanged: safe-area-context reports the Android insets                               |
| DirectChat composer (`position: absolute`, `bottom: 0`)                                                                                                    | inside an unpadded `flex: 1` view within a bottom-edge `SafeAreaView` | Unchanged (Task 15 moves it to the sticky view)                                       |
| HouseChat composer (BaseChat)                                                                                                                              | tab screen, above the tab bar                                         | Unchanged                                                                             |
| FABs on root-stack screens: DrugTesting (`bottom: 30`), PaymentDashboard and Treasury (`bottom: normalize(24)`)                                            | under a 48dp three-button navigation bar                              | `marginBottom: insets.bottom`                                                         |
| App-wide toast (`NotificationContext`, `bottom: 10`)                                                                                                       | under the navigation bar                                              | `marginBottom: insets.bottom`                                                         |
| `WIZARD_BUTTON_CONTAINER` (OrgSetup, ChoreSetup, PhaseConfigSetup, PhaseCustomization)                                                                     | exported, never used                                                  | Not touched (dead code)                                                               |
| Full-screen overlays (`top: 0` … `bottom: 0`: SubscriptionHandler, SignUpWebView, PaymentWebView)                                                          | cover the window                                                      | Unchanged                                                                             |

The FABs and the toast get the inset on iOS too, where it lifts them clear of the home indicator
(a visible change on notched iPhones, checked at the Mac checkpoint). The parents are plain views,
so the inset is not counted twice.

Tests (written first, verified failing on the old code): the Android spacer height and the iOS
height, each FAB's `marginBottom`, and the toast's. They spy on the `require`d
`react-native-safe-area-context`: an `import * as` namespace under Babel interop is a copy that a
spy misses.

### Task 15: keyboard on react-native-keyboard-controller

`react-native-keyboard-manager` (IQKeyboardManager, which no longer builds on RN 0.88) and
`react-native-keyboard-aware-scroll-view` (APSL) are removed. The per-screen result, with the test
that pins each one, is the **After (Task 15)** column of every table in
`docs/build/react-native-0.88-keyboard-audit.md`.

**Packages** (exact): `react-native-keyboard-controller` 1.22.9 (peers `react-native-reanimated`

> = 3), `react-native-reanimated` 4.7.1 (peers RN 0.86–0.88, `react-native-worklets` 0.13.x) and
> `react-native-worklets` 0.13.1 (the newest 0.13 patch; peers RN 0.86–0.88). They resolve against
> RN 0.88.1 and React 19.3 with no override. `react-native-worklets/plugin` is the last Babel plugin
> and is left out under Jest; `scripts/babel-config.test.js` asserts both.

**The keyboard layer.** `src/components/rats-keyboard`, `rats-scroll-view` and `index.js` are the
only importers of keyboard-controller (ESLint `no-restricted-imports`, with `src/**/__tests__/**`
also allowed because tests inspect the library's mocked components).

- `RatsKeyboardProvider` (in `index.js`, inside `GestureHandlerRootView`, around `App`) renders
  `KeyboardProvider` and the app-root toolbar.
- `RatsKeyboardToolbar`: keyboard-controller's `KeyboardToolbar` with Prev/Next and Done, iOS only.
  It is a JS view absolutely positioned in its parent, so it is also rendered inside `RatsModal`,
  ManualPaymentModal and DischargeGuestModal, and in every native-stack modal route.
- `RatsKeyboardStickyView` (the chat composers), `RatsKeyboardAvoidingView`,
  `RatsAndroidResizeView`, `RatsKeyboardScreenLayout`, `useRatsKeyboardHeight`,
  `IQ_KEYBOARD_DISTANCE` (10) and `KEYBOARD_TOOLBAR_SPACE`.
- **Toolbar allowance.** IQKeyboardManager's toolbar was the field's input accessory view, so the
  keyboard frame included it and every APSL gap was measured from its top. keyboard-controller's
  toolbar is a separate 42pt view (53pt over a keyboard with rounded corners). On iOS the scroll
  view's `bottomOffset`, the avoiding view (added to `keyboardVerticalOffset`, which grows its padding) and the composers'
  sticky offset add it back, so the visible gaps stay the same.

**`RatsScrollView`.** Same props, rendering keyboard-controller's `KeyboardAwareScrollView`.

- `bottomOffset` = `extraHeight` (APSL default 75) + `extraScrollHeight` (default 0), + 42 on iOS.
  An explicit `bottomOffset` wins.
- `resetScrollToCoords` is a `scrollTo` on `keyboardWillHide`, with keyboard-controller's own
  scroll-back turned off so the two do not fight. `enableResetScrollToCoords={false}` keeps the
  position.
- `enableAutomaticScroll={false}` is `enabled={false}`. `keyboardShouldPersistTaps` (default
  `'always'`), `keyboardDismissMode="on-drag"`, the hidden indicator and the pre-existing
  contentContainerStyle replacement are unchanged.
- It now works on Android at every call site; `enableOnAndroid` and the no-op `behavior` are
  dropped. `innerRef` receives the scroll view.
- `IQ_SCROLL_VIEW_PROPS` turns a former plain `ScrollView` into a `RatsScrollView` that keeps React
  Native's defaults (`'never'`, no dismiss on drag, indicator shown) with IQKeyboardManager's 10pt
  gap and its scroll back on hide.

**Screens.**

- **Chat.** `KeyboardAwareFlatList` → `FlatList`. The composer is in `RatsKeyboardStickyView` with
  the same layout props. It is lifted by the keyboard height minus what it sat on while the keyboard
  was down (DirectChat: the bottom safe-area inset; HouseChat: the tab bar height, read from
  `BottomTabBarHeightContext`), plus the toolbar. While the keyboard is up, the inverted list's
  `paddingTop` keeps the newest message above the composer. BaseChat's `translateY` and
  `calculateInputOffset` are gone, and with them the direct/group offset mix-up (audit §5 note 4).
  `useChatLogic` no longer touches KeyboardManager; its keyboard listeners stay for the list
  padding.
- **HouseSetup.** `bottomOffset={IOS ? normalize(100) : undefined}`: IQKeyboardManager's 100pt
  distance, now for this screen only (it used to leak app-wide once the address field was
  focused). Automatic scroll is on for both platforms (it was Android-only, with IQ on iOS). The
  Android `setHeight(normalize(115))` path is kept.
- **IQKeyboardManager-only screens** (audit §5 note 6):
  - ApplyScreen, ApplicationDetailScreen, DrugTestForm (outer), OxfordOnboardingWizard (the three
    steps with fields), IntakeFormScreen, FinancialRecordForm and the unreachable
    BusinessMeetingDetail use `RatsScrollView` with `IQ_SCROLL_VIEW_PROPS`.
  - The FormModal's plain-view forms and ChoreSetup's modal get `RatsModal`'s avoiding view on both
    platforms.
  - DischargeGuestModal pads its overlay.
- **Pinned footers outside a `RatsModal`**: EditUserInfoFormView, GuestInvites (GuestSetupForm),
  OperatorSetupWizard and OxfordOnboardingWizard. adjustResize kept these footers above the Android
  keyboard; they are now in `RatsAndroidResizeView`. On iOS they stay under the keyboard as they did
  with IQKeyboardManager.
- **FilterForm** keeps `enableAutomaticScroll={IOS ? false : true}`: on iOS the bottom sheet's
  avoiding view does IQ's job. The no-op `behavior` and an unused import are removed.
  GuestUpdateFormView (unreachable) uses `RatsScrollView` with React Native's defaults in place of
  the bare APSL view. NewAccount drops an unused APSL import.

**Deviations from the plan, and why.**

1. **Toolbar in native-stack modal routes.** The plan lists the root and the RN `Modal` surfaces.
   iOS also presents the root stack's `presentation: 'modal'` routes above the app root, which
   hides the root toolbar on all 59 of them (ResidentPayment, TwoFactorSetup, FinancialRecordForm,
   DirectChat and the rest). `RatsKeyboardScreenLayout` is the modal group's `screenLayout`, so each of those
   screens renders its own toolbar.
2. **Avoiding views on Android too.** keyboard-controller sets every `Modal` window to
   `SOFT_INPUT_ADJUST_NOTHING` (`ModalAttachedWatcher.kt`), so Modal windows stop resizing on
   Android. `RatsModal` and ManualPaymentModal therefore pad on both platforms (they were iOS-only),
   and DischargeGuestModal gets an avoiding view it never had.
3. **Exports beyond the three named in the plan** (listed above). The screens need an avoiding
   view, an Android-only resize view and a keyboard-height hook without importing
   keyboard-controller themselves.
4. **`react-native-iphone-x-helper` 1.3.1 is now a declared dependency.** It came in only as an APSL
   dependency, while `src/util/platform.ts` (and BaseChat, before this task) import it directly.
   Removing APSL removed it. It is pinned at the version that was resolved.
5. **HouseChat now shows the toolbar.** IQKeyboardManager was switched off there, so it had none.
   DirectChat always showed IQ's toolbar. Both composers now sit on the toolbar.
6. **The typecheck baseline is regenerated** (`--update`, still 125). The 10 `nav-bar.test.tsx`
   errors are unchanged, but TypeScript now prints the props type with "... 4 more ..." (the
   reanimated types make `ViewStyle` longer), so their identity strings changed. No other line
   differs.
7. **Global Jest mocks.**
   - `react-native-reanimated/mock`.
   - keyboard-controller's own mock, with `KeyboardToolbar` replaced by a named component. The
     library's mock _is_ React Native's `View` (with statics assigned onto it), so tests could not
     find the toolbar.
   - The bottom-tabs mock gains `BottomTabBarHeightContext`.
8. **Task 2 tests.** HouseChat, OperatorSetupWizard and DirectChat lose their local keyboard-manager
   mock, and CreateGuest's APSL mock becomes a keyboard-controller one. No case changed. The two
   APSL cases in `rats-scroll-view.behaviour.test.tsx` now pin the keyboard-controller mapping, as
   that file's header planned (same count, plus 7 new cases).

**Tests added.** The modal, structural and pinned-footer tests were run against the HEAD versions
of their 13 production files (none of which imports APSL or keyboard-manager): 22 fail and 6 pass,
the 6 being negative cases such as "no toolbar on Android". The other new tests target code that
needs the removed packages at HEAD, and the worklets Babel test fails on the HEAD config.

- `rats-keyboard.test.tsx` (13): provider and toolbar per platform, the sticky view, the avoiding
  view offset, the resize view, the screen layout and the height hook.
- `RatsScrollView` mapping: 9 cases in the behaviour test.
- Toolbar on iOS and not on Android inside `RatsModal`, ManualPaymentModal and DischargeGuestModal,
  each field inside the avoiding view (`rats-modal.keyboard.test.tsx`, `PaymentDashboard.test.tsx`,
  `DischargeGuestModal.test.tsx`).
- Chat composers in `RatsKeyboardStickyView` with the old layout props and offsets
  (`DirectChat.test.tsx`, `BaseChat.keyboard.test.tsx`).
- HouseSetup's `bottomOffset` per platform and its Android `setHeight` path
  (`HouseSetup.keyboard.test.tsx`).
- One structural test per IQKeyboardManager-only screen: the field's nearest keyboard ancestor is
  a `RatsScrollView` or `RatsKeyboardAvoidingView`
  (`src/components/rats-keyboard/__tests__/keyboardAncestor.ts`). The pinned-footer screens'
  footers sit in the resize view, and FormModal forms are inside the modal's avoiding view.
- Two Babel config tests.

**For the Mac checkpoint, beyond its list.**

- The toolbar's Prev/Next on the wizards: every step stays mounted (audit §5 note 8), so Next can
  move to a field on an off-screen step.
- The toolbar position inside `react-native-modal` sheets with margins: it sits at the bottom of the
  modal's content view.
- Android modals and bottom sheets (FilterForm, the FormModal) with the new avoiding view.
- Chat composers on a notched iPhone and on a 3-button-navigation Android device.

#### Pre-existing fix: navigation state logging

`index.js` logged the whole navigation state on every change in production
(`onStateChange={state => console.log('state', state)}`). Route params can carry guest data, so
this broke the no-PII-logging rule. Removed in its own commit (Task 15 Step 4); nothing else read it.

### First simulator run (after Task 15)

A clean Debug build (iPhone 18 Pro simulator, Xcode 27.2) and a launch against Metro found two
issues; both are fixed.

- **App deployment target 15.0 → 15.1.** Task 13 set the pods to 15.1 (RN 0.88's
  `min_ios_version_supported`) but left the app target's 12 build configurations at 15.0, so the
  link warned that Hermes and every pod were "built for newer iOS-simulator version (15.1)". The
  App Store would have offered the app to iOS 15.0, where `hermesvm` cannot load. All 12 are now
  15.1; the relink has no such warnings.
- **Launch red screen: "Module provider RNDatePickerManager does not conform to
  RCTModuleProvider".** react-native-date-picker 5.0.13 (the latest release) declares
  `codegenConfig.ios.modulesProvider` → `RNDatePickerManager`, a legacy `RCTViewManager` with no
  `getTurboModule:`. RN 0.88's generated `RCTModuleProviders` logs the error (red in Debug, a log
  line in Release) and skips the entry. On iOS the library's JS uses only
  `NativeModules.RNDatePicker`, which the TurboModule interop layer serves when a module has no
  provider (`RCTTurboModuleManager.mm`), so the picker worked either way. The patch
  (`patches/react-native-date-picker+5.0.13.patch`, now two hunks with a header) drops the iOS
  `modulesProvider` and keeps the Fabric `componentProvider`. The relaunch logs nothing. Opening a
  date picker on a device is part of the Mac checkpoint's `rats-datepicker` check.
- Not fixed (pre-existing, same on `main`): `Info.plist` lists `Quicksand-SemiBold.ttf`, which is
  not in the bundle; no style uses it.

### First Android build and emulator run (after Task 15)

`./gradlew assembleDebug` succeeded on the first run (9m 37s) once the SDK had platform
`android-37.0`, build-tools 37.0.0 and NDK 27.1.12297006 (now installed locally). No fixes were
needed. It settles the two items left to CI:

- **stripe-android** resolves to 23.24.0 (`debugRuntimeClasspath`), as Stripe RN 0.83.0 declares.
- **Merged manifest** (`processDebugMainManifest`): `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`,
  `FOREGROUND_SERVICE`, `ACCESS_NOTIFICATION_POLICY` and any full-screen intent are absent;
  `POST_NOTIFICATIONS` is present; minSdk 24, targetSdk 36; `adjustResize` kept.

Warnings, none acted on: D8 "Invalid stack map table" notes on `play-services-auth` 21.5.0 (D8
recomputes the frames); AGP deprecation notices for `android.newDsl=false` and
`android.builtInKotlin=false` (spec choices) and the old variant APIs some libraries use.

On the `regroup-e2e` emulator (API 34) the debug APK cold-starts in 1.3s under Fabric to the
landing screen, laid out below the status bar (Task 14), with no errors. JS warnings: the unset
`GOOGLE_MAPS_API_KEY` (no `.env` in that worktree) and `setLayoutAnimationEnabledExperimental`
being a no-op under the New Architecture.

- Not fixed (pre-existing, same on `main`): Android ships no Quicksand font (no files under
  `android/`, no `assets` in `react-native.config.js`), so the theme's Quicksand families fall
  back to Roboto there.

### Signed-in checks against the Firebase emulators (after Task 15)

The `E2EEmulator` (iOS) and `e2eEmulator` (Android) builds were run against local auth, Firestore,
Storage and Functions emulators (project `demo-regroup-e2e`), seeded with the Maestro personas by
a scratch Admin-SDK script. The repo's seeder `e2e/setup/seedTestData.js` was never committed (#170
later added one, below).

**Upgrade regression found and fixed here: Android crash on every sign-in.** `RatsAvatar` sized its
initials as `viewLayout.height / 2`, and `viewLayout` starts at `{ height: 0 }`, so the first render
used font size 0. The old architecture accepted that; RN 0.88's New Architecture Android text layer
throws `IllegalArgumentException: FontSize should be a positive value. Current value: 0`, which is
fatal. iOS accepts 0. The measured size now applies only once the height is above 0, pinned by
"never 0 before the first layout".

**Pre-existing bugs on `main`, fixed in separate PRs and merged in:**

- #165: residents crashed on sign-in (`GuestSelectionButton` read the always-null
  `state.guests.selectedGuest`), and operators spun forever (a `houses.adminIds` list query the
  house read rule always denies).
- #166: `useCharterCompliance` called `.filter` on the id-keyed guests map. Symbolicated from the
  iOS build's source map to `charterComplianceQueries.ts:56`.

**Results (both platforms):**

| Flow                                                                  | Result                                                                                                      |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `guest-home`, `guest-activity-dispute`, `signup`                      | Pass                                                                                                        |
| `guest-payment-history`, `operator-manage-guests`, `oxford-dashboard` | Pass with a `scrollUntilVisible` before the tap (the flows tap below the fold)                              |
| `operator-house-settings`, `operator-disputes`                        | Every assertion passes; the logout subflow then taps `profile-tab` while a pushed screen covers the tab bar |
| `guest-log-chore`                                                     | The chore completes; the flow taps a second "Skip" (`Index: 1`) the photo prompt does not have              |
| `operator-setup-wizard`, `operator-applications`                      | Not run: "Add Home" depends on a never-dispatched action; the flow never taps the native approve alert      |

The flow-side problems (scrolling, logout, the photo prompt, iOS's combined accessibility labels
such as `"\uf015, Oxford House Hub, Dashboard — …"`, and the missing seeder) are on `main` too and
are left for a separate change.

### Merges of main after the signed-in checks

Four PRs from `main` were merged in; the upgrade-specific parts are recorded here.

- **#167, residents' payment history.** `getPaymentHistory` queried by `houseId` alone, which the
  payments read rule denies for a resident, so the history failed for every resident. It now also
  filters on `guestUserId`. The branch-only `payments.oplog` suite was updated to pin the new query.
- **#168, one type for `payments.createdAt`.** The webhook writes a Timestamp; the app's manual
  payment wrote an ISO string, and Firestore orders all strings above all Timestamps, so manual
  payments sorted above every card payment. On this branch the writer uses the modular `Timestamp`
  export from `@react-native-firebase/firestore` (main uses `FirebaseFirestore.Timestamp`). The
  `payments.oplog` manual-payment case now expects the logged Timestamp form (`{__ts}`), equal to
  the returned date. A migration script for existing string values is on main
  (`functions/src/scripts/migratePaymentCreatedAtToTimestamp.ts`), to run after the mobile release.
- **#169, the `@claude` bot's verify step** (workflow only). Tested on #170: the bot ran
  `claude-verify.sh regroup/mobile` and committed a verified test.
- **#170, Maestro e2e for payment history and a committed seeder** (`maestro/scripts/seed/`, refuses
  any project not `demo-` and any non-loopback emulator host). `guest-rent-history` and
  `operator-manual-payment` pass on the iPhone simulator and the Android emulator against builds of
  this branch. On an Android build from before #168 merged in, `operator-manual-payment` failed at
  its order assertion, with the manual record's `createdAt` stored as a string. The runner now
  targets the E2EEmulator build, and the e2e emulators bind to `127.0.0.1` only.

After the last merge (17ccf77b): typecheck ratchet 121 (baseline 121), Jest 5,998 passed (402 suites).

## 7. Verification

### 7.1 Suites, on the final tree (17ccf77b, 2026-11-03, macOS, Node 22, Java 21)

| Suite                       | Before (§2, RN 0.72)           | After                                                                       |
| --------------------------- | ------------------------------ | --------------------------------------------------------------------------- |
| Unit (`npx jest`)           | 328 suites; 5,264 pass, 2 todo | 402 suites; 5,998 pass, 2 todo, 0 fail                                      |
| Typecheck ratchet           | 137                            | 121 (baseline 121; every entry mapped in Appendix B)                        |
| Security rules              | 27 suites, 591 pass            | 28 suites, 615 pass (tests added on `main` came in with the merges)         |
| Integration (`--runInBand`) | 48 tests: 29 pass, 19 fail     | 55 tests: 35 pass, 20 fail; equal to the final recovery target (Appendix A) |

CI runs the unit suite and the ratchet on every push of the branch.

### 7.2 Mac checkpoint: what was run here (simulator and emulator)

- **Builds.** iOS `E2EEmulator` and `E2EStaging` (simulator) and Android `e2eEmulator` and `e2eStaging`
  build, and `scripts/verify-ios-variants.sh` / `scripts/verify-android-variants.sh` pass every
  assertion: bundle id and label, embedded JS bundle and its E2E marker, Firebase project, ATS or
  cleartext policy, launch-arguments linkage, Sentry uploads skipped for e2e. iOS `Release` and
  Android `assembleRelease` are refused by the release guard with a `pk_test_` key, as designed:
  the store builds need the owner's live key. iOS `Debug` built and launched in the first simulator
  run (§6). `Podfile.lock` is committed and `pod install` is clean.
- **A simulator build made with `CODE_SIGNING_ALLOWED=NO` cannot sign in.** The verify script's
  header uses that flag, which is fine for inspecting artifacts; the app it produces has no
  entitlements blob, the simulator keychain rejects Firebase Auth, and every sign-in shows "Something
  went wrong". The JS bundle was byte-identical to a signed build that signs in. Install a normally
  signed build (as `maestro/README.md` does) for any flow.
- **Maestro, full iOS suite** (`maestro/scripts/run-flows.sh`, E2EEmulator, emulators seeded by
  `maestro/scripts/seed/`): 6 of 16 pass: `smoke`, `signup`, `guest-home`, `guest-activity-dispute`,
  `guest-rent-history`, `operator-manual-payment`. The 10 failures are flow-side, as on `main`:
  taps below the fold without a scroll (`guest-payment-history`, `guest-rent-payment`,
  `operator-manage-guests`), logout from behind a pushed screen (`guest-log-chore`,
  `operator-house-settings`, `operator-disputes`), iOS's merged accessibility label on "Oxford House
  Hub" (`oxford-dashboard`, `oxford-onboarding`), and the setup-wizard and applications flows (§6).
  The two payment flows also pass on the Android emulator.
- **Stripe test PaymentSheet** ran on both platforms before the merges (the e2e payment work).
- **Signed-in app checks** on both platforms: §6, "Signed-in checks against the Firebase emulators".

- **Parity run after merging `main` (2026-11-06, launch plan P2 Task 2; `b9d882f9`, which includes the P1 e2e-build guard).**

  - Setup: the iOS `E2EEmulator` build on the dedicated `regroup-e2e` simulator (iPhone 17, iOS 27.0), with no production build installed, so the guard passes. The emulators were seeded with the e2e sandbox's Stripe test key in `regroup/functions/.secret.local` and `E2E_STRIPE_ACCOUNT_ID` set. Without them the payment dashboard's callables fail ("Neither apiKey nor config.authenticator provided") and `operator-manual-payment` fails at `manual-payment-fab`.
  - **Results, iOS and Android, with the RN 0.72 Android baseline.** These were corrected after the final review, which read the run logs. A green Maestro exit is not a pass when a key step never ran.

    | Flow                      | iOS 0.88                   | Android 0.88                        | Android 0.72 (`main`)    |
    | ------------------------- | -------------------------- | ----------------------------------- | ------------------------ |
    | `smoke`                   | pass                       | pass                                | not run                  |
    | `signup`                  | key step never ran         | key step never ran                  | key step never ran       |
    | `guest-home`              | pass (key assert optional) | pass (key assert optional)          | not run                  |
    | `guest-activity-dispute`  | key step never ran         | key step never ran                  | fails at sign-in         |
    | `guest-rent-history`      | pass                       | pass                                | not run                  |
    | `operator-manual-payment` | pass                       | pass 6 of 7 (one blank-screen hang) | fails at sign-in, 5 of 5 |

  - **`signup` (flow fixed 2026-11-06):** the rewritten flow fills every field by test ID, ticks the terms box, and requires landing on NewAccount or OrgSetup. It **passes on Android 0.88**. On iOS every input completed, but Maestro's XCUITest driver crashed while reading the screen for the final assert (`viewHierarchy … code: 500`), so iOS needs a clean rerun. The original run, before the fix: after 60 s it reached neither `new-account-screen` nor `org-setup-screen`. The form shows "You must agree to the Terms of Service", because the flow never taps `terms-of-service-checkbox`. The same happens on 0.72, where that checkbox could not be checked at all: it threw inside Formik (§4, fixed here). **Flow defect, not a regression.**
  - **`guest-activity-dispute`:** the flow long-presses the `activities-list` container and then waits for `dispute-modal`, which never appears ("Run flow when id: dispute-modal is visible… SKIPPED"), so nothing is submitted.
    - The app doesn't open disputes by long-press. Each disputable activity has a DISPUTE button (`dispute-activity-button-<id>`, `hooks/useBaseActivityScreen.ts`).
    - A one-off probe on Android 0.88 that taps that button reached the "Dispute Activity" screen for another resident's chore, with its reason field and DISPUTE button.
    - **Stale flow, not a regression.** Submitting a dispute on a device is in the §7.3 pass.
  - **Dispute submission is blocked on Android 0.88 by a pre-existing bug** (found 2026-11-06 by the corrected flow; tracked in **#174**).
    - When the dispute (or confirm) modal opens, `ActivityScreen` and `Disputes` pass `setModalShowing` to show the global **"Loading…"** modal (`screens/Activity/ActivityScreen.tsx:165`, `screens/Disputes/Disputes.tsx:189`, fired from `onModalShow` in `BaseActivityScreen.tsx:106`).
    - On Android 0.88 that modal stacks on top of the dispute form and stays there, so the reason field and DISPUTE button can't be reached.
    - The wiring is unchanged on `main`. iOS likely hid it, because a second native modal can't present over the first. It is pre-existing code, so per spec §4.4 it is **recorded, not fixed in #160**.
    - The fix (show the loading modal only while a submission is in flight, with a test) is in the coverage matrix (RES-005/RES-006 stay `fail`) for right after the merge.
    - `maestro/flows/guest-activity-dispute.yaml` now drives the real path (DISPUTE button, submit, then a Firestore check that `activities/test-activity-b1` is `disputed`) and will pass once it is fixed.
  - **Automated since the review (2026-11-06):**
    - **Deep links:** `deep-link-invitation-cold.yaml` and `-warm.yaml` open a `regroup-app://` invitation link with the app stopped or backgrounded. They require the app to route to signup with the invitation shown and the email filled in. Both pass on Android 0.88; the cold one only after a #175 blank start.
    - **Upgrade in place:** `maestro/scripts/upgrade-in-place.sh` (with `maestro/upgrade/*.yaml`) can't run from RN 0.72. The 0.72 E2EEmulator build shows "Something went wrong" at sign-in on iOS, as its Android build does, so there is no old session to carry. It stays a device item (§7.3) and is ready for the next upgrade.
  - **`guest-home`:** `week-summary-card` was visible on both platforms, but its assert is `optional: true`, so the coverage-matrix rule keeps that row `fail` until P6 makes it required.
  - **`operator-manual-payment` on Android 0.88** (tracked in **#175**, with the later signup runs that showed the same blank cold start): one of 7 runs hung on a blank white screen when the app relaunched for the flow's second sign-in, with no crash in logcat. The other 6 passed.
  - **The 0.72 baseline:**
    - Built with JDK 17, as CI does; RN 0.72's Android plugin fails `jlink` on JDK 21.
    - The 0.72 Android `e2eEmulator` build never reaches `house-tab` after sign-in: in `guest-activity-dispute`, and in all 5 `operator-manual-payment` runs.
    - So on Android, 0.88 is strictly better than `main`, and none of the 0.88 results above is an upgrade regression.
  - Android setup: the `e2eEmulator` APK on the `regroup-e2e` AVD (API 34), re-seeded before each flow, built at `b9d882f9`. The guard pulled the installed APK and found the `regroup-e2e-variant=emulator` marker in the Hermes bundle. The AVD also had the production debug build `com.regroup.app` installed; the guard refuses that, so it was uninstalled.
  - **Parity verdict:** nothing that worked on `main` broke. The four flows that really exercise their action pass on both platforms. The two stale flows (`signup`, `guest-activity-dispute`) fail the same way on both versions, and P6 rewrites them; their coverage-matrix rows are `fail`.

- **Gradle wrapper integrity (2026-11-06).** This PR replaced the binary `gradle-wrapper.jar`, and CI executes it.

  - Its SHA-256 (`55243ef5…1145c`) matches Gradle's published checksum for 9.4.1 (`gradle-9.4.1-wrapper.jar.sha256`). Both tracked wrapper jars, regroup's and homegroups', match official Gradle checksums.
  - The `regroup-android-build` job now runs `gradle/actions/wrapper-validation`, pinned to commit `8da46b53` (v6.4.1), before any `./gradlew`.

- **Store-build guards on 0.88 after merging `main` (2026-11-06, launch plan P2 Task 4, `320df796`).**
  - The guard unit tests pass, as part of the full mobile suite: 406 suites, 6082 tests.
  - iOS `E2EEmulator` and `E2EStaging` build, and `scripts/verify-ios-variants.sh` passes all 28 assertions.
  - Android `e2eEmulator` and `e2eStaging` build, and `scripts/verify-android-variants.sh` passes all 20 assertions.
  - iOS `Release` and Android `assembleRelease` are both **refused** by the release guard (`STRIPE_PUBLISHABLE_KEY is empty; a release build requires a pk_live_ key`), as designed. The build-level refusal was with an empty key. The `pk_test_` case is covered by `scripts/release-guard.test.js` and, on Android, by the CI step that runs `regroupReleaseGuard` with `STRIPE_PUBLISHABLE_KEY=pk_test_x`; one `stripeKeyReleaseProblem` handles both. Store builds with the live key move to the launch plan's production device pass (P9).

- **Simulator pass by hand, and the layout regression it found (2026-11-08, iOS `E2EEmulator`, emulators).**

  - **Upgrade regression, fixed here:** a `width: '100%'` card inside a parent that shrinks to its content (`alignItems: 'flex-start'` or `'center'`) now takes the content's width. The old layout engine resolved it against the screen. `experimental_LayoutConformance` doesn't help: the default is already `compatibility` (`YGErrataAll`).
    - `GuestHome`'s HEALTH SCORE card collapsed to its padding. The wrapper now has `alignSelf: 'stretch'`. A build without the fix fails the new `HEALTH SCORE` assert in `maestro/flows/guest-home.yaml`; with it, the assert passes.
    - `GuestList`'s header and rows shrank. Its list container now uses `alignItems: 'stretch'`. Checked by screenshot with and without the fix.
  - **Stale build warning:** an `E2EEmulator` app built before these runs threw `undefined is not an object (evaluating 'e.getItem')` on opening the guest list, which then spun forever. A fresh build of the same source doesn't. Rebuild before judging a screen.
  - **Pre-existing bugs found, not fixed here (spec §4.4), tracked in #182 and the follow-ups it links:** email signup never writes the user document; the activity feed and Disputes drop the week's last day; Profile spins after signing out and back in; direct messages are denied by the rules and spin forever; house chat is titled "undefined undefined"; Contacts' ADMIN section is never populated.
  - **Upgrade regression, fixed here: form modals opened from a sheet-style screen never appeared on iOS.** UIKit logged `Attempt to present RCTFabricModalHostViewController on RCTRootViewController`, because the root is already presenting the sheet. House Settings' Details, Chores, Managers, Admin Management, Phases and Guests did nothing, among other `showFormModal` callers. The App Store build opens them (owner, 2026-11-08). `ScreenModalHost` now hosts the app's modals in the top sheet on iOS; Android and tab screens keep the root host. Checked on the simulator: those six, Add Room and the Issues filter all open. RN's core is prebuilt here, so a native patch wouldn't take effect, and presenting from the top view controller would also let the Loading modal stack over forms on iOS (#174).

  - **Upgrade regression, fixed here: the meeting finder drew nothing.** Its results, spinner and empty and error messages sat in a view with `zIndex: -50`, which RN 0.88 draws behind the screen, so all of it was invisible. The search bar is now raised instead, so its address dropdown still opens over the results.
  - **Pre-existing bug the regression hid, fixed here because it's costly: the finder searched in a loop.** Its location effect depended on a callback that changed every render, and each new location started another search: 10,268 searches in one visit, against the emulator. It now reads the location once. Checked on the simulator: one search per visit, and results near the location.

  - **Pre-existing bug, fixed here: an operator's guest tab read "No guests in this house" with residents in the house.** Nothing selected a guest for an operator at sign-in. `useDefaultGuestSelection` now picks a resident and keeps the selection inside the selected house, so Change home no longer leaves a resident of the previous house on screen. With a guest now selected by default, `GuestHome` schedules a rent reminder only for the signed-in person's own record, so operators aren't reminded about a resident's rent.

  - **Pre-existing bug, fixed here: the phase advancement banner could never appear.** `getRecentWeekSummaries` filtered by guest but not house. The rules refuse that query and no index serves it, and the app treated the error as zero compliant weeks. It now filters by house too, which uses the existing index.

  - **Pre-existing bug, fixed here: the app and server disagreed about the week.** `useCurrentWeek` worked in UTC and the server in the house's timezone, so from Sunday evening in the US the app showed a new, empty week while activities still counted toward the old one. It now uses the house's timezone and the server's default. Bare dates in activity queries now mean that whole local day, so the feed and Disputes keep the week's last day, and the check-in guard, which passes today as start and end, matches today. Days left is counted to the week's end, so Sunday reads 0. Not changed: `getTodaysDate` and the `weekdays` component still use the device's day, and a screen left open across midnight keeps its week until it remounts.

  - **Pre-existing bug, fixed here: the signed-in admin was never recorded.** Nothing called `setUserAsAdmin`, so every operator's profile showed no name and no Add Home or Two-Factor Authentication, and chat, the activity feed and Disputes got no admin. `DataProvider` now records it at sign-in and clears it on logout and for non-admins. Also: a completed chore was labelled "Chore changed" in the feed, and the signup password fields now relax secure entry under E2E as login does, so Maestro can type into them.

  - **Pre-existing bugs, fixed here:** the profile tab spun forever for anyone logging in after a logout without restarting the app, because `loggingOutSuccessful` was never reset. Payment History read Stripe charges rather than Firestore `payments`, the history of record (owner decision D4), so it could disagree with Pay Rent. Finishing Oxford onboarding sent the operator back into the wizard, because the dashboard opened with the stale cached house.
  - **Payment history, after independent review:** staff now see a resident's full history by guest record, including cash for a resident with no account and payments from before the account linked. Refunded and disputed payments no longer show as paid, on either history screen, and get no receipt. CSV export no longer crashes on a Firestore date, and its dollar column holds dollars. Card payments get their document id as their row id, since the webhook writes none.
  - **Known, not fixed here:** #174 still blocks submitting a dispute on Android (a Loading modal covers the form). Paying the same amount twice in one UTC day shows a generic error (`RENT-012`). The review also found, unfixed: a late `payment_failed` event can overwrite a paid record as failed; "Mark resolved" is denied by the rules for every client; a card payment has no description and no row until the webhook lands; a won dispute still reads "Disputed", because the webhook doesn't record the outcome.

### 7.3 Device pass: automated part (2026-11-11), and what is left for devices

Run against `71a8c2c6`, again at `819632f1` (#232 and #233 merged in; same results except document upload, row 4), and a third time at `bfa9005e` (main merged in) with the row 6 fixes, on the iOS 27 simulator (E2EEmulator) and Android emulators at API 30, 34 and 36 (e2eEmulator), with the e2e emulators seeded. The flows and drivers are listed in `maestro/README.md` ("Device-pass suites") and as rows `EMU-001`–`EMU-014` in `docs/e2e/coverage-matrix.md`.

| Pass row | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1        | Pass. The iOS build logs `firebase.json found at …/regroup/mobile/firebase/firebase.json` (a build phase line, not a runtime one). Smoke passes on both.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 3        | Rent reminder passes (Android): scheduled for Friday 09:00 through notify-kit's alarm receiver, fires as "Rent Reminder" on `default-channel-id`, cancelled when the balance is 0. It uses `allowWhileIdle`, so Android may deliver it up to an hour late. Pushes (`push.sh`): on the E2EStaging build with real FCM, no FCM token was ever saved (same on `main`; fixed by #251/#252). With the fix, resident pushes show on `default-channel-id` (the channel the server sends) open and in the background, admin in the background, and a data-only push leaves the app up. Resident pushes were data-only and showed nothing in the background (same on `main`): fixed by #253, deployed 2026-11-11, and #255. iOS `simctl push`: resident and admin banners pass; silent pushes are refused.          |
| 4        | Document upload and a cancelled picker pass on both. First run (`71a8c2c6`): only with #232's `storage.rules` loaded, since without them every upload failed (#195); rerun at `819632f1`, with #232 merged into this branch: pass on the branch's own rules. **Android category alert:** Android shows at most three alert buttons, so Drug Test Result, Compliance Certificate, Other and Cancel never appear (same on `main`). **PDF export:** Android opens an empty share sheet, because the PDF is passed only as `Share.share`'s `url`, which React Native sends on iOS alone (same on `main`); iOS export is off by design. **CSV import:** no screen links to it, so it can't be reached (same on `main`). There is no cancel for an upload in progress. |
| 5        | Date picker, stat charts, house search with location, Android back (API 36) and modal swipe (iOS) pass. Swipe and the dispute form fail on Android under #174's "Loading…" overlay. House search lists no houses: the rules let only a house's own members read it, so a signed-out visitor's search is refused (same on `main`). Keyboard: every audited field stays above the keyboard on iOS (9/9) and Android (8/9; the ninth is the #174 dispute form).                                                                                                                                                                                                                                                                                                     |
| 6        | **Pass after two fixes for upgrade-caused failures.** `edgeToEdgeEnabled=true` turns edge-to-edge on at every API level. (a) House Settings: ten entries outgrow the screen, and the plain View clipped its DONE footer at the screen bottom, under the navigation bar (126px on API 30's three-button bar, 54px on API 34 and 36). The entries now scroll and the footer is a bottom-edge safe-area view, outside the scroll. (b) Full-screen `RatsModal`s reserved the status bar and the bottom inset on iOS only, so on Android the header drew under the status bar and a form's Save/Cancel row under the navigation bar (7px on API 34 and 36, 70px on API 30). Both now come from the root `useSafeAreaInsets()`, as `IOSStatusBar` does: a native `SafeAreaView` inside the Android Modal window measures a bottom inset of 0. Measured on House Settings > Managers (`SCREEN=managers-modal`), since the dispute modal does not open on Android (row 9). Every screen the driver can open is clear on API 30, 34 and 36. |
| 7        | Custom-scheme invitation links, cold and warm, pass on both. Resume from the background passes on both. Universal links stay manual: the repo's AASA files list only `com.rats.dev` (with two different team ids), so the e2e bundle can't open them. Links other than invitations only bring the app forward: the React Navigation linking config is never passed to `NavigationContainer`.                                                                                                                                                                                                                                                                                                                                                                     |
| 8        | Activity times pass on both: the feed shows exactly the host-computed `EEEE, MMMM do yyyy hh:mm a`. The resident home shows no week start or end dates, so there is nothing to compare there. A DST boundary passes on both: complaint times 90 minutes either side of the zone's last two changes match (`device-dst-complaints`).                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 9        | Signup passes on both. The new account's password must meet the app's rules, or SIGN UP stays disabled. Dispute submit passes on iOS and fails on Android: #174 is closed, but at `bfa9005e` the dispute modal still does not open on Android (API 30, 34 and 36). **New, API 36 only:** with the keyboard up in a modal, one Back press hides the keyboard and also closes the modal, losing what was typed (API 34: only the keyboard closes). It fails `operator-manual-payment` (OPS-002) on API 36; it passes on API 34. Likely Android 16's predictive back under targetSdk 36. |

What still needs a device or production: a real push on an iPhone, including a data-only one, which the simulator refuses (row 3); iOS universal links (row 7; Android App Links fail because `assetlinks.json` names `com.rats.dev`, same on `main`, for P5); Stripe decline and 3DS (P7); upgrade in place, moved to P9 (`DEVP-003`), and store Release builds and the Sentry upload (P9). Step-by-step instructions: `regroup/docs/operations/manual-tasks/2026-11-11-rn-0.88-device-runbook.md`, which replaces steps 1–9 of `2026-11-06-rn-0.88-merge-device-pass.md`.

The original list of device checks:

- Upgrade in place from the current store build, on both platforms: no forced sign-out, FCM still
  delivers, and (iOS) paying leaves no stale rent reminder.
- Pushes: a data-only push and a `notification`-type push in the foreground, a background push on
  Android landing in the `default-channel-id` channel. The rent reminder scheduled and cancelled on a device.
- Stripe: decline and 3DS cards on a device.
- Store `Release` builds with the live key; a Sentry Release upload of a Hermes source map with a
  debug ID.
- Files and reports: document upload and cancel, CSV guest import, PDF export (Android).
- UI: house search with location, both charts, the date-picker modal, a `RatsModal` swipe dismiss,
  the Android 16 back gesture, the keyboard on every audited screen (§5.3).
- Layout: edge-to-edge on Android 15+ and on API 30.
- Links: cold-start universal link and URL, warm URL, scene reconnect.
- Signup: tick the terms box, submit, and land on NewAccount or OrgSetup. Disputes: tap DISPUTE on another resident's activity and submit. On both platforms; the Maestro flows for these are stale (§7.2).
- iOS Hermes `Intl`: week start/end and `formatInTimeZone` against Android, including a DST
  boundary.
- Firebase config pickup on iOS: the Xcode log line `firebase.json found at …`.

### 7.4 Risks

- **Native behaviour that unit tests cannot see:** notifications (new library and channel ids),
  keyboard avoidance, edge-to-edge insets and the New Architecture's stricter layout (the
  `RatsAvatar` crash was one such case). §7.3 lists the device checks that cover them.
- **Store upgrade path:** sign-in persistence and pending reminders across the version jump are
  untested until the owner's upgrade-in-place run.
- **Pinned-as-is behaviours** (§6, Task 10) look like bugs and are unchanged on purpose.

### 7.5 Rollback

Revert the merge and ship the previous version as a new build. Device state moves forward and is
not undone by a rollback: notification channels created by `react-native-notify-kit` stay on the
device, and the Firebase SDKs (iOS 12.x) may have migrated their local caches. Server data needs no
rollback: #168's Timestamp `createdAt` is the type the Stripe webhook already wrote, so every app
version reads it.

### 7.6 Follow-ups

- RNFirebase 27 (SPM and dynamic frameworks, Kotlin ≥ 2.4), and with it Stripe 0.84 and SwiftPM.
- React Native Testing Library 14.
- Retire the namespaced test-mock layer (Task 10f deviation).
- Fix the Maestro flows in §7.2, and the behaviours pinned as-is (§6).
- Run `migratePaymentCreatedAtToTimestamp` (#168) after the mobile release.

## Appendix A: integration baseline and recovery targets

Each passing test maps to the latest Task 10 group among the modules its import graph evaluates at
load (type-only imports excluded; computed by walking relative imports). After Task 9 only the
harness passes; each group restores its suites.

The baseline ran the services as Admin, which bypasses the security rules. From Task 9 they run
as signed-in users, so a baseline pass the rules deny does not come back. The last column is the
target under the rules, checked against `firestore.rules` and, for the list query, measured.

| Suite                                   | Passing at baseline (Admin) | Load graph reaches                                                | Restored by | Target under the rules                               |
| --------------------------------------- | --------------------------- | ----------------------------------------------------------------- | ----------- | ---------------------------------------------------- |
| `harness.integration.test.ts` (new)     | —                           | none                                                              | Task 9      | 7 of 7                                               |
| `activity.integration.test.ts`          | 4 of 6                      | 10b                                                               | 10b         | 4 (since #164: `getActivities` filters by `houseId`) |
| `guestWeekTransfer.integration.test.ts` | 5 of 5                      | 10b                                                               | 10b         | 5 (since #164)                                       |
| `weekSummary.integration.test.ts`       | 5 of 5                      | 10b                                                               | 10b         | 5                                                    |
| `activity.emulator.test.ts`             | 1 of 18                     | 10b                                                               | 10b         | 0: the case sends no `loggedBy` (stale API)          |
| `guestCRUD.integration.test.ts`         | 6 of 6                      | 10a, 10b, 10c, 10d (`guest.tsx` → `house.tsx` → `storage.tsx`, …) | 10d         | 6                                                    |
| `meetings.integration.test.ts`          | 8 of 8                      | 10a–10d                                                           | 10d         | 8                                                    |

Expected passing after each group, run with `--runInBand`: Task 9 7, 10a 7, 10b 21, 10c 21, 10d 35,
10e 35 (the 29 baseline passes less the one the rules deny, `activity.emulator`'s stale-API case,
plus the 7 harness cases). Before #164 merged, the three `getActivities` cases were denied too (its
`guestId`-only query), and the targets were 18 and 32. A group that
recovers fewer than its target is investigated before its commit; one that recovers more means a
rule or a prediction here was wrong, and is recorded.

Failing at baseline (pre-existing):

- `activity.integration.test.ts`:
  - logActivity creates an activity document in Firestore and is readable back;
  - logActivity creates a meeting activity with correct data.
- `activity.emulator.test.ts`, every case except "logActivity should set default timestamp if not provided":
  - logActivity: chore, meeting, work with hours, status COMPLETED by default, week summary after logging;
  - getActivities: all for a guest, filter by type, filter by date range, limit, reverse chronological order;
  - updateActivity: notes, status;
  - deleteActivity: soft delete;
  - Week Summary Generation: chores completed, meetings attended, hours worked, activity count.

## Appendix B: typecheck baseline mapping

Each regeneration maps every removed baseline entry either to the new entry that re-words it or to
"fixed". Line numbers are the new ones. The 0.72 tree is no longer installed, and the statements are
unchanged.

### Task 3 (137 → 126)

**Re-worded (26): same code, new message from React 19 / RN 0.88 / library types.**

| File                                                                                 | Count | Old identity → new identity                                                                                              |
| ------------------------------------------------------------------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------ |
| `rats-modal/__tests__/rats-modal.test.tsx` (42, 51, 60, 74, 83, 92, 104, 116, 125)   | 9     | TS2740 missing modal props: the type lists `animationIn: "bounce" \| …` → `animationIn: Animation \| CustomAnimation<…>` |
| `nav-bar/__tests__/nav-bar.test.tsx` (61, 79, 97, 115, 133, 153, 173, 192, 211, 229) | 10    | TS2322 props not assignable: the target type lists `guest` before `children` (React 19's `children` typing)              |
| `ios-status-bar/__tests__/ios-status-bar.test.tsx` (112)                             | 1     | TS2322 `statusBarAnimation`: target `StatusBarProps & {backgroundColor?}` → RN 0.88's generated `Readonly<Omit<…>>`      |
| `rats-button/__tests__/rats-button.test.tsx` (64)                                    | 1     | TS2741 `title` missing: `ButtonProps` → its expanded `Readonly<{ title: string; … }>`                                    |
| `hooks/__tests__/useBaseActivityScreen.test.ts` (280)                                | 1     | TS2322: `ActivityType \| "all"` → `"all" \| ActivityType`                                                                |
| `screens/Profile/GuestInvites.tsx` (67)                                              | 1     | TS2322 navigation prop → TS2769 (React 19 reports component props as an overload)                                        |
| `screens/StatUpdates/NewMeeting.tsx` (118)                                           | 1     | TS2322 `Partial<User>` → TS2769, same cause                                                                              |
| `state/queries/__tests__/applicationQueries.test.ts` (286)                           | 1     | TS2322 `{ name; email }` → TS2353 excess property `name`                                                                 |
| `state/queries/__tests__/oxfordQueries.test.ts` (123)                                | 1     | TS2322 `FinancialRecord`: TypeScript truncates the printed type one field earlier (`… 12 more …` → `… 13 more …`)        |

**Fixed by upstream types (11): removed, no replacement.**

- `rats-avatar.test.tsx`: TS2741 `source` missing, ×7.
- `StaffNotesFeed.tsx`: TS2322 `RatsText` props, ×2.
- `HouseActivity.tsx`: TS2322 `RatsText` `textAlign: string`, ×2.

No entry was added for code this task wrote.

### Task 8 (126 → 125)

Fixed: `rats-checkbox.tsx` TS2769 (the native `CheckBox` overload); the component no longer
renders it. Nothing added. The 26 new identities are exactly the re-wordings
above, and every other new error was fixed in code (§6, Task 3).
