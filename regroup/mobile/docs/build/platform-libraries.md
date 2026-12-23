# Regroup mobile: platform libraries, notifications and Sentry privacy

Reference for the native-facing libraries `regroup/mobile` uses since the React Native 0.88 upgrade, and what the
app sends to Sentry. The short rules are in [`../../AGENTS.md`](../../AGENTS.md). Decisions and evidence for the
upgrade: [`react-native-0.88-upgrade.md`](react-native-0.88-upgrade.md). Exact versions are in `package.json`.

## Libraries

- **Firebase:** RNFirebase 26, modular API only ([`../../.claude/rules/firebase.md`](../../.claude/rules/firebase.md)).
- **Keyboard:** `react-native-keyboard-controller` (`src/components/rats-keyboard/`). A modal or native-stack modal
  route renders its own `RatsKeyboardToolbar` (iOS Prev/Next/Done); the root has one too. keyboard-manager and
  keyboard-aware-scroll-view are gone.
- **Modal:** `react-native-modal` 13.0.2 with `patches/react-native-modal+13.0.2.patch` (RN 0.88 removed
  `InteractionManager`); applied by `postinstall` (`patch-package`), so an `--ignore-scripts` install must run
  `npx patch-package` itself.
- **Icons:** per-family `@react-native-vector-icons/fontawesome5`, `/ionicons`, `/material-icons`.
- **Stripe:** `@stripe/stripe-react-native` 0.83.0 (0.84 needs dynamic frameworks; RNFirebase needs static). Decision:
  [`stripe-rn-version-decision.md`](stripe-rn-version-decision.md).
- **Sentry:** `@sentry/react-native` 8.
- **Android edge-to-edge:** screens and FABs outside a tab bar or header add `useSafeAreaInsets()` themselves.

## Notifications

`react-native-notify-kit`. One Android channel, `default-channel-id` ("General",
`src/services/notifications/channels.ts`), for server pushes and rent reminders. iOS foreground presentation is set
in `firebase.json` (the one at the package root, `react-native` key).

- **Rent reminder** (S9b): a trigger notification (`src/services/notifications/rentReminder.ts`) on the house's
  cadence: monthly houses 9am three days before the 1st, every other house the Friday before Monday; one per guest,
  rescheduled by GuestHome.
- **Taps** (S9a): `notificationTaps.ts` collects them from RNFirebase (`getInitialNotification`,
  `onNotificationOpenedApp`) and notify-kit (`getInitialNotification`, foreground and background `PRESS`; the
  background handler is registered in `index.js`), and Splash delivers each as an app link of kind `notification`,
  held while signed out. `notificationTap.ts` opens the message data's `screen` (the server's `PushScreen` list,
  `regroup/functions/src/util/pushTarget.ts`; keep the two equal) for its role only, once the signed-in navigator
  shows; anything else stays on the start screen.
- A push that names a house (`houseId`) needs the role in that house by the ID token's claims (resident screens: the
  guest claim, in the account's own house), and the app first switches the selected house to it with the house
  switcher's `selectHouseById` (`notificationTapEnv.ts`); a house without that claim is never selected. Claims are the
  ID token's, so one from before a removal can still select the house until the claims-updates refresh lands; the
  callables read live claims and refuse it, while the rules accept that token as they do everywhere in the app until
  it refreshes.
- `webBilling` (the operator's subscription pushes) opens `openWebBilling('my-account')`, the paywall's link-out, for
  an account that owns a subscription (`subscriptionMetadata.subscriptionId`).
- The server side (how pushes are built, `pushMessage`, tap targets): `.claude/rules/regroup-firestore-gotchas.md`
  at the repo root ("Push tap targets").

## Push tokens

- Splash registers this device's FCM token on the signed-in user (`users/{uid}.messagingToken`, arrayUnion, with
  `messagingTokenAddedAt: serverTimestamp()`, which the rules refuse to be later than the server's time;
  `src/services/messagingToken.ts`), only for a real account: never for an anonymous session (owner decision
  2026-12-02; Splash asks for push permission only when neither the user doc nor Firebase Auth's user is anonymous,
  and the `addMessagingToken` thunk refuses either, quietly), and never while logging out. Sign-up converts the
  anonymous session in place (`createUser` clears `state.anonymous`) and gets its token then.
- The `logout` thunk first runs `releaseDevicePushToken` (`src/services/pushTokenRelease.ts`, M8): arrayRemove of
  this device's token from the user, plus `deleteToken`, side by side after reading the token, each step bounded at
  2 s (at most 4 s in all), best effort (never blocks the sign-out, never logs the token; inert on the portal), so the
  next account signed in here doesn't get this one's pushes and Splash registers a fresh token for it.
- If both fail offline, the server's `onUserPushTokenClaim` takes the token off the old account once the next one
  registers it (`.claude/rules/regroup-firestore-gotchas.md`, "One account per push token (M8)").
- Maestro can't check FCM delivery: the device check is DEVS-027 in
  [`../e2e/coverage-matrix.md`](../e2e/coverage-matrix.md).

## Sentry privacy (S15)

- `beforeSend` rebuilds every JS event with the allowlist scrubber shared with web and functions
  (`src/config/sentryScrub.ts`, one of four identical copies tested from
  `regroup/functions/src/__tests__/util/sentryScrub.test.ts`; change all four together) plus a few device facts
  (`src/config/sentryPrivacy.ts`). No breadcrumbs in JS or native (`maxBreadcrumbs: 0`), no tracing, no extras, user
  or request.
- `logException(error, label)` sends the label as the `context` tag: a short fixed label, never a person's details.
  A new tag needs adding to `MOBILE_TAG_KEYS` (`sentryPrivacy.ts`), or it is dropped.
- `src/util/__tests__/logExceptionLabels.test.ts` (scan in `src/util/__tests__/logLabelScan.ts`) is a tripwire, not a
  proof; the scrubber is the real control. It fails on free text that could reach Sentry: a `logException` label,
  any text argument of an Error built anywhere in app code, text or a `.message`/`.name`/`.email`-style property
  passed as the error, direct `Sentry.*` calls outside `src/util/logging.ts`, the text given to listed message
  helpers, and any `@sentry/*` import outside `SENTRY_IMPORT_FILES` (App.tsx, util/logging, config/sentry\*,
  services/operator-setup). Interpolation is allowed only for an allowlist keyed by `file#function` (step names, ids,
  counts, error codes): moving or renaming a `logException` call site that interpolates means moving its key too. It
  cannot see types: a plain variable passed as the error is assumed to be an error, and an UPPER_CASE identifier a
  fixed constant.
- Native crashes, ANRs and app hangs bypass the JS scrubber (native stack, reason text, device context and the native
  SDK's per-install `user.id`).
- `src/config/__tests__/sentrySdk.test.ts` runs the real SDK with these options.
- DSN, which builds report, and source-map uploads: [`release-and-e2e-builds.md`](release-and-e2e-builds.md#sentry-dsn-and-uploads).
