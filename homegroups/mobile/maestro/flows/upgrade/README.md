# RN 0.88 upgrade flows (Task 12)

Maestro flows for the remaining checks of the React Native 0.88 upgrade's Task 12 (signed-in smoke, Stripe test cards, Hermes dates, React Navigation 7 walks, layout open items). The 8 flows in `maestro/flows/` are unchanged. These flows are written from source and **have not been run yet**; see [Needs live verification](#needs-live-verification).

They sit in a subfolder, so `maestro test maestro/flows/` and `maestro/config.yaml` (`flows/*`) do not pick them up.

## Flows

Personas are seeded by `homegroups/scripts/seed-e2e.js` (`seed-e2e-data.js`): `test-admin`, `test-unclaimed-member`, `test-treasurer` and `test-filler`, all `@homegroups-e2e.com`, with the shared `E2E_TEST_PASSWORD`. The seed ids used here: groups `e2e-admin-group` ("E2E Admin Group", admin: test-admin, subscription active), `e2e-unclaimed-group`, `e2e-treasurer-group` (treasurer: test-treasurer, admin: test-filler), `e2e-invite-target-group` ("ZZZ E2E Invite Target Group", invite code `ABC123`); meeting `e2e-admin-meeting-1` ("E2E Weekly Meeting", Wednesday 19:00, no lat/lng).

| Flow                                 | Checks                                                                                                             | Persona (default)                | Prerequisites beyond the seed                                                                        | Writes to homegroups-e2e?                                                     | Platforms    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------ |
| `smoke-signed-in-tour.yaml`          | Email sign-in, group list, overview, members, announcements, treasury, meetings, chat, sponsors, service positions | test-admin                       | none                                                                                                 | no                                                                            | both         |
| `chat-send-photo.yaml`               | Chat attach -> Photo Library -> system picker -> preview -> Send; image message listed                             | test-admin                       | a photo in the device gallery; Storage rules allow the upload                                        | yes: one chat message + one Storage object                                    | both         |
| `treasury-add-entry.yaml`            | Add a $12.34 income transaction with a unique description; listed                                                  | test-admin                       | none                                                                                                 | yes: one transaction (changes the balance)                                    | both         |
| `stripe-create-group-test-card.yaml` | Create-group wizard, CardForm with 4242 4242 4242 4242, new group overview                                         | test-admin                       | `-e STRIPE_E2E=1` and Stripe **test** keys on the e2e callables; Google Places reachable             | yes: a new group + Stripe test customer, PaymentMethod, subscription          | both         |
| `stripe-donation-test-card.yaml`     | Donate tile -> card -> PaymentSheet with 4242...; "Thank You!"                                                     | test-admin                       | `-e STRIPE_E2E=1`; `groups/e2e-admin-group.stripeConnectAccountId` = a test connected account        | yes: a donation doc + a $10 test PaymentIntent                                | both         |
| `meeting-finder-map.yaml`            | Meetings tab chips (type, day), list, map toggle                                                                   | test-admin                       | none (optional `MEETING_LAT`/`MEETING_LNG`)                                                          | no                                                                            | both         |
| `qr-screen-renders.yaml`             | QR check-in screen: header, well-formed check-in URL, date line                                                    | test-admin                       | none                                                                                                 | no                                                                            | both         |
| `android-notification-prompt.yaml`   | Android 13+ "Allow RecoveryConnect to send you notifications?" after sign-in; taps Allow                           | test-admin                       | none (adb reset commands in the header if the prompt does not show)                                  | FCM token in `users/{uid}.fcmTokens` (the Task 12 "push token written" check) | Android only |
| `nav-meetings-tab-detail.yaml`       | Meetings tab -> meeting card -> Meeting Details -> Back                                                            | test-admin                       | a meeting card near the device location (seeded meeting has no lat/lng): `MEETING_LAT`/`MEETING_LNG` | no                                                                            | both         |
| `nav-onboarding-seeker.yaml`         | Onboarding "Find Meetings" (anonymous) -> Main; optional signed-in seeker -> Meetings tab                          | none; part 2 `SEEKER_EMAIL`      | part 2: a persona with `onboardingData.intent == 'seeker'`                                           | no                                                                            | both         |
| `nav-onboarding-member-join.yaml`    | Onboarding "Find My Group" -> search -> Join -> sign in -> that group's overview -> Back to list                   | test-filler (`ONBOARDING_EMAIL`) | **reset the persona's onboarding fields before every run** (below)                                   | yes: membership + `onboardingComplete`/`onboardingData`                       | both         |
| `nav-onboarding-admin-claim.yaml`    | Onboarding "Set Up My Group" -> value prop -> unclaimed group -> Claim -> sign in -> overview                      | test-filler                      | reset onboarding fields; target group unclaimed (seeded E2E Unclaimed Group is)                      | yes: membership + onboarding fields                                           | both         |
| `nav-onboarding-create.yaml`         | Onboarding "Set Up My Group" -> no results -> "Create This Group" -> sign in -> CreateGroup                        | test-filler                      | reset onboarding fields                                                                              | yes: onboarding fields (no group is created)                                  | both         |
| `nav-group-link.yaml`                | `homegroups-app://group-overview?groupId=` warm and cold -> overview -> one Back to the list                       | test-admin                       | none; optional `INVITE_CODE` for the join link                                                       | no; part 3 (`INVITE_CODE`) adds a membership                                  | both         |
| `nav-chat-info-back.yaml`            | Chat -> chat info -> "View Group Profile" (popTo) -> overview -> Back -> group list                                | test-admin                       | none                                                                                                 | marks chat read only                                                          | both         |
| `nav-handoff-back.yaml`              | Handoff completion -> popTo treasury -> Back -> overview                                                           | test-filler, then test-treasurer | `treasurer-handoff-completion.yaml` run first; `-e HANDOFF_SETUP=1` lets the filler accept           | yes, **destructive**: completes the handoff; re-run `seed-e2e.js` after       | both         |
| `hermes-dates.yaml`                  | Meeting time, chat timestamp, treasury report dates, sobriety counter; no "Invalid Date"/NaN                       | test-admin                       | `users/{test-admin}.recoveryDate` = e.g. `"2020-01-15T00:00:00.000Z"`                                | yes: one chat message                                                         | both         |
| `layout-open-items.yaml`             | Screenshots: MeetingModal with keyboard; milestone and sobriety medallion horizontal rows                          | test-admin                       | none (the seed sets test-admin's `sobrietyStartDate`)                                                | no                                                                            | both         |
| `auth-password-masked.yaml`          | Sign Up and Login password fields hold bullets, not the typed text (fix ac525b00)                                  | none (signed out)                | none                                                                                                 | no                                                                            | both         |
| `nav-sobriety-tracker-back.yaml`     | Profile -> Sobriety Tracker -> Back, twice; Profile has no header Back (no duplicate pushed)                       | test-admin                       | none (seeded `sobrietyStartDate`)                                                                    | no                                                                            | both         |
| `layout-keyboard.yaml`               | Screenshots with the keyboard up: Enter Invite Code modal, group chat composer                                     | test-admin                       | none                                                                                                 | no (fields are focused, never typed into)                                     | both         |
| `layout-keyboard-dm.yaml`            | Screenshot with the keyboard up: direct-message composer (Messages tab -> thread)                                  | test-treasurer (`DM_EMAIL`)      | a DM thread with test-filler (create before, delete after); **blocked**, see findings                | yes (the thread)                                                              | both         |

Tags: every flow has `upgrade`; plus `read-only`, `writes-data`, `stripe`, `navigation`, `android-only`.

## Shared subflows (new, in `maestro/subflows/`)

- `upgrade-login.yaml`: cross-platform sign-in. The existing `login.yaml` hardcodes the iOS `appId` and keeps the iOS Keychain session, so on iOS a flow asking for one persona can run as whichever persona signed in last. This copy clears the Keychain on its first launch.
- `upgrade-open-group.yaml` (`GROUP_NAME`), `upgrade-open-tile.yaml` (`TILE`), `upgrade-back.yaml` (header back by its "Go back" label), `upgrade-meetings-tab.yaml`, `upgrade-onboarding-start.yaml` (`INTENT`), `upgrade-onboarding-auth.yaml`.
- `upgrade-open-tile.yaml` centres the tile before tapping it: the overview scrolls under the tab bar, and an uncentred Treasury tile's centre landed on the Meetings tab. For `announcements` and `treasury` it then dismisses the one-time FeatureTooltip modal by its `feature-tooltip-<featureId>` testID. While that modal is up, iOS exposes nothing else on screen, and its title text never matches because the label starts with an icon glyph.

## Validation status (iOS 2026-12-15, Android 2026-12-17, Debug builds on homegroups-e2e)

iOS: iPhone 17 Pro simulator (iOS 27.0 runtime, Xcode 27.3). Android: Pixel emulator `hg-e2e-api36`
(API 36, 3-button navigation), the Debug APK from 2026-12-09 (no native change since; JS from
Metro). The app at PR #406's tip (960e1b67, which includes this upgrade) plus the group-link fix
below; on Android also the Treasury fix below. #405's rules deployed to homegroups-e2e (including
the `treasury_overviews` fix). homegroups-e2e was re-seeded after each run.

| Flow                         | iOS                                                                                         | Android API 36                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| meeting-finder-map           | pass                                                                                        | pass                                                                                         |
| qr-screen-renders            | pass                                                                                        | pass                                                                                         |
| nav-chat-info-back           | pass                                                                                        | pass                                                                                         |
| nav-meetings-tab-detail      | pass (`-e MEETING_LAT=39.7817 -e MEETING_LNG=-89.6501`, Springfield IL)                     | pass (same inputs)                                                                           |
| nav-onboarding-seeker        | pass                                                                                        | pass                                                                                         |
| layout-open-items            | pass; the screenshot shows the Add Meeting sheet's focused Address field under the keyboard | pass; same Address field under the keyboard                                                  |
| smoke-signed-in-tour         | pass                                                                                        | pass with the Treasury fix; Treasury crashed without it (below)                              |
| nav-group-link               | pass with the linking fix; fails without it (checked both ways on the simulator)            | pass                                                                                         |
| auth-password-masked         | pass                                                                                        | pass                                                                                         |
| nav-sobriety-tracker-back    | pass                                                                                        | pass                                                                                         |
| layout-keyboard              | pass; both inputs sit above the keyboard                                                    | pass; the chat composer sits above the keyboard; the invite code input isn't focused (below) |
| android-notification-prompt  | n/a                                                                                         | pass                                                                                         |
| chat-send-photo              | pass (`xcrun simctl addmedia booted <photo.jpg>` first)                                     | pass (`adb push` and a media scan first)                                                     |
| hermes-dates                 | pass; dates read correctly, with the two known date bugs below                              | pass                                                                                         |
| treasury-add-entry           | pass                                                                                        | pass                                                                                         |
| treasurer-handoff-completion | pass (setup for nav-handoff-back)                                                           | not run (it hardcodes the iOS app id)                                                        |
| nav-onboarding-member-join   | pass (2026-12-18, with #406 and #411; three fixes below)                                    | not run since the fixes                                                                      |
| nav-onboarding-admin-claim   | pass (2026-12-18, same)                                                                     | not run since the fixes                                                                      |
| nav-onboarding-create        | pass (2026-12-18; the flow now waits for an option inside the modal)                        | not run since the fixes                                                                      |
| nav-handoff-back             | pass (2026-12-18, `-e HANDOFF_SETUP=1`, with #406 and #411)                                 | not run since the fix                                                                        |
| layout-keyboard-dm           | pass (2026-12-18, with #406 and #411); no software keyboard in that run (DM finding)        | not run since the fix                                                                        |
| stripe flows                 | not run (need Stripe test keys on the e2e callables)                                        | not run                                                                                      |

Findings. The blank band under headers and the group link were upgrade regressions, both fixed;
the rest predate the upgrade (`main` has the same code and rules):

- **Blank band under every stack header, both platforms, fixed (824422c8):** screens under a
  navigation header showed an empty strip about the height of the status bar between the header
  and their content, and a gap above the tab bar (seen on Treasury, Members, group chat, QR
  Check-In, Add Transaction). 48 screens wrapped their content in `SafeAreaView` from
  `react-native-safe-area-context` with the default edges; its insets are relative to the app-root
  provider, so it re-added both system bars. Screens under a header now pad only left and right,
  headerless tab screens top, left and right (`src/navigation/safeAreaEdges.ts`, pinned by
  `safeAreaEdgeSites.test.ts`).
- **Treasury crashed after a group's first transaction, fixed on #406 (abf78c4d):**
  `onTransactionWrite` creates `treasury_overviews/{groupId}` without `prudentReserve`, and
  `GroupTreasuryScreen` called `prudentReserve.toFixed` on `undefined` (a render error). Seen on
  Android because the iOS run had added e2e-admin-group's first transaction. A missing reserve now
  reads as 600, the no-overview default.
- **Direct messages couldn't be opened, fixed (#406 + #411):** Member Details -> Message
  (`checkCanMessage`) and the Messages inbox (`getConversationsForUser`) read the other member's
  `users/{uid}` doc, which only its owner may read. Owner decision: the `getMessagingProfiles`
  callable returns name, photo and DM consent for people who share a group (by `members` docs);
  `users` rules are unchanged. The inbox lists only unread DMs, so the DM flow's thread needs
  `unreadCounts[<persona uid>] >= 1`. In the 2026-12-18 run the simulator showed no software
  keyboard (likely a hardware keyboard connected after a reboot), so that screenshot doesn't
  settle the keyboard layout; rerun with I/O > Keyboard > Connect Hardware Keyboard off.
- **Android, Enter Invite Code:** the input has `autoFocus` but isn't focused when the modal opens,
  so no keyboard comes up (iOS focuses it). Minor.

- **Group link, fixed:** `homegroups-app://group-overview?groupId=` opened the overview as the only
  screen in the Home stack, so there was no Back to the group list. The linking config set no
  `initialRouteName` for the Home stack, and React Navigation 7's `getActionFromState` builds the
  action with `initial: true`. Fixed on #385 by moving the config to `src/navigation/linking.ts`
  with `initialRouteName: 'GroupsList'` (unit tests in `src/navigation/__tests__/linking.test.ts`).
- **Treasury, any group with no transactions:** opening it alerted `[firestore/permission-denied]`.
  `TreasuryModel.getTreasuryStats` reads `treasury_overviews/{groupId}`, which doesn't exist until
  the group's first transaction, and the read rule `isGroupMember(resource.data.groupId)` errors on
  a missing doc. Fixed on PR #405; deployed to homegroups-e2e only.
- **Onboarding group search never found a group, fixed (#406 + #411):** the search ran a `groups`
  query before sign-in, which the rules deny. Signed out, the app now calls the
  `searchGroupsByName` callable (public fields only); `searchGroupsByLocation` no longer requires
  sign-in. The first e2e run found the callable capped `limit` at 20 while onboarding asks for 50;
  the cap is now 50.
- **Joining a group failed for non-admins, fixed (#406 + #411):** after writing the members doc
  the app incremented `groups/{id}.memberCount`, which only admins may update, so joins from
  onboarding, Group Search and the overview failed halfway ("Failed to complete action"), and
  leaving did the same. Owner decision: `onMemberWrite` recounts the group's members on every join
  and leave, and the app no longer writes the count.
- **Onboarding forgot the person who signed in to join, fixed on #406:** after sign-in the app
  completed onboarding as a signed-out seeker (a stale `user` in `handleAuthSuccess`), so the
  choice was never saved and the app opened the group list instead of the joined group. It now
  reads the user from Firebase Auth.
- **A non-admin treasurer couldn't complete a handoff, fixed (#406 + #411):** the batch updates
  `servicePositions/{positionId}`, which only admins could update. Owner decision: a rule lets the
  outgoing treasurer move the position they hold to the incoming treasurer in the batch that
  completes their accepted handoff (`lastHandoffId`), and nothing else.
- **Sobriety dates:** "Since 1/14/2020" for a stored `2020-01-15T00:00:00Z` in US time zones (the
  known day-early date-only bug), and "6 years, 11 months, 7 days" where the day part is total days
  mod 30.
- Also seen in the app log: `Error getting admin activity status: [firestore/permission-denied]`
  for test-treasurer. Not investigated.
- Verified on iOS from the "Needs live verification" list: regex `id` matching, `upgrade-back.yaml`'s
  "Go back" label, the Meetings tab label, the chat info button point, the meeting finder's chip
  swipes, the handoff "Review Request" and "has accepted" card taps, and that a linked overview's
  Back reaches the group list (with the fix).

## Validation status (2026-12-09, Debug builds on homegroups-e2e)

Run on an iPhone 17 Pro simulator (iOS 27) and a Pixel 7 emulator (API 36, 3-button navigation).

| Flow                    | iOS               | Android API 36                                                 |
| ----------------------- | ----------------- | -------------------------------------------------------------- |
| meeting-finder-map      | pass              | pass                                                           |
| qr-screen-renders       | pass              | not yet (emulator bundle download too slow)                    |
| nav-chat-info-back      | pass              | pass                                                           |
| nav-meetings-tab-detail | pass              | detail screen reached (screenshot); assertion fixed afterwards |
| nav-onboarding-seeker   | pass              | pass                                                           |
| everything else         | not yet validated | not yet validated                                              |

Treasury flows were blocked by a pre-existing rules gap: opening Treasury showed a Firestore
permission-denied alert (collection-group query on `treasurerHandoffs` with no `{path=**}` rule;
fixed by PR #405, deployed to homegroups-e2e).
On Android, a fresh launch downloads the whole dev bundle from Metro over the emulator's host
link; when that link degrades (seen after a host disk-full restart) launches take minutes and
flows time out at "Skip". Cold-boot the emulator (`-no-snapshot-load`) before a run.

## Run

Before any run: `npm run e2e:guard -- ios` (or `android`) from `homegroups/mobile`. Export the password first (`export E2E_TEST_PASSWORD=...`); it is never written into a file.

Maestro's debug output (`--test-output-dir`, and `~/.maestro/tests/`) stores every `-e` value, the password included, in plain text in `commands.json`. Keep it out of the repo and delete it after a run.

Xcode 27 has no Simulator.app: simulators open in Device Hub (`Xcode.app/Contents/Applications/DeviceHub.app`). An Xcode update can remount the iOS runtime and shut a booted simulator down; Maestro then reports 0 devices. Boot it again (`xcrun simctl boot <udid>`).

With a simulator and an emulator both connected, Maestro picks one on its own: pass `--device <udid>` (iOS) or `--device emulator-5554` (Android) on every run.

iOS simulator:

```bash
cd homegroups/mobile
npm run e2e:guard -- ios
maestro test \
  -e APP_ID=org.recoveryconnect \
  -e EMAIL=test-admin@homegroups-e2e.com \
  -e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD" \
  --exclude-tags android-only,stripe \
  maestro/flows/upgrade/
```

Android emulator (once per API level; pick the device with `--device`, see `adb devices`):

```bash
cd homegroups/mobile
npm run e2e:guard -- android
maestro --device emulator-5554 test \
  -e APP_ID=com.recoveryconnect \
  -e EMAIL=test-admin@homegroups-e2e.com \
  -e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD" \
  --exclude-tags stripe \
  maestro/flows/upgrade/
```

A single flow: `maestro test -e APP_ID=... -e E2E_TEST_PASSWORD="$E2E_TEST_PASSWORD" maestro/flows/upgrade/qr-screen-renders.yaml`.

Stripe flows, only when the e2e callables use Stripe test keys: add `-e STRIPE_E2E=1` and drop `stripe` from `--exclude-tags`. Without the flag they fail at the first step on purpose.

Optional inputs: `GROUP_NAME`, `MEETING_LAT`/`MEETING_LNG`, `ONBOARDING_EMAIL`, `ONBOARDING_GROUP_NAME`/`ONBOARDING_GROUP_ID`, `SEEKER_EMAIL`, `GROUP_ID`, `INVITE_CODE`, `FILLER_EMAIL`, `TREASURER_EMAIL`, `HANDOFF_SETUP=1`.

### Controller setup and order

1. Seed: `homegroups/scripts/seed-e2e.js` (restores roles after `nav-handoff-back.yaml`).
2. Gallery photo for `chat-send-photo.yaml`: `xcrun simctl addmedia booted photo.jpg`; Android: `adb push photo.jpg /sdcard/Pictures/` then a media scan (command in the flow header).
3. Sobriety date for `hermes-dates.yaml` and `layout-open-items.yaml`: `users/{test-admin uid}.recoveryDate` = `"2020-01-15T00:00:00.000Z"`. Use the same value on the main-build run.
4. Before **each** onboarding flow: delete `onboardingComplete` and `onboardingData` from the onboarding persona's `users/{uid}` doc.
5. Run order: read-only flows first, then `writes-data`, then the onboarding flows, then `nav-handoff-back.yaml` last (it consumes the handoff state), then re-seed.
6. Hermes comparison: run `hermes-dates.yaml` (and `smoke-signed-in-tour.yaml`) on a `main` iOS build with the same seed and compare the `hermes-*.png` screenshots pairwise.
7. DM thread for `layout-keyboard-dm.yaml` (once the DM finding is fixed): create
   `direct_message_threads/{uidA}_{uidB}` (the two uids sorted) for test-treasurer and test-filler,
   with `participants`, `lastMessage`, `unreadCounts`, `createdAt` and `updatedAt` as
   `DirectMessageModel.initializeOrGetThread` writes them, and delete it after the run.

## Needs live verification

Selectors or behaviour read from source but not seen on a device:

- Regex `id` matching (`group-overview-screen-.*`, `meeting-item-.*`, `meeting-qr-button-.*`, `meeting-card-.*`, `group-chat-screen-.*` and similar): the same open question as the existing flows.
- `upgrade-back.yaml`: Maestro matches the header back button's accessibility label ("Go back") on both platforms.
- `upgrade-meetings-tab.yaml`: iOS tab label "Meetings, tab, 2 of 5" (bottom-tabs 7.21) matches; otherwise the fallback point (30%, 94%).
- `chat-send-photo.yaml`: iOS PHPicker cell label ("Photo, <date>"); Android Photo Picker content-desc ("Photo taken on <date>"), and whether Android needs an "Add"/"Done" confirm.
- `stripe-create-group-test-card.yaml`: Google Places suggestion at index 1; CardForm card-number selector; focus auto-advance through expiry, CVC and ZIP; ZIP presence on Android.
- `stripe-donation-test-card.yaml`: every PaymentSheet selector ("Card number", "MM / YY", "CVC", "ZIP"/"Postal code", "Pay $10.00"); a saved-card list for a returning test customer.
- `nav-chat-info-back.yaml`: the header info button point (93%, 9%).
- `nav-handoff-back.yaml`: "Review Request" and "has accepted" card taps; "Complete Handoff" button at index 1 (the header title is index 0).
- `nav-onboarding-*`: the onboarding text search returns the seeded group by full name; `group-not-found-button` appears for a no-result search; Back from the routed overview reaches the group list.
- `nav-group-link.yaml`: one Back from a linked overview reaches the group list (two handlers see the same URL; see the flow header); the iOS 'Open in "Homegroups"?' alert text.
- `layout-open-items.yaml`: MeetingForm placeholders are matchable; the backdrop point (50%, 8%) closes the MeetingModal.
- `treasury-add-entry.yaml`: tapping the "Date" label leaves the save button reachable with the keyboard up.
- `meeting-finder-map.yaml`: the horizontal swipe reaches `type-chip-Religious` and `day-chip-Sat`.

## Needs testID (app code not changed here)

| File:line                                                       | Element                              | Proposed testID                                                                          |
| --------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------- |
| `src/navigation/MainTabNavigator.tsx:407-415`                   | Meetings tab                         | `tab-meetings` (`tabBarButtonTestID`; also Groups `tab-groups`, Messages `tab-messages`) |
| `src/screens/homegroup/GroupChatScreen.tsx:304`                 | Chat header info button              | `group-chat-info-button`                                                                 |
| `src/screens/homegroup/GroupScheduleScreen.tsx:691` (root View) | Schedule screen root                 | `group-schedule-screen-${groupId}`                                                       |
| `src/screens/homegroup/GroupScheduleScreen.tsx:707-709`         | "Add Meeting" button                 | `schedule-add-meeting-button`                                                            |
| `src/screens/homegroup/GroupSponsorsScreen.tsx:321` (root View) | Sponsors screen root                 | `group-sponsors-screen-${groupId}`                                                       |
| `src/screens/meetings/MeetingDetailScreen.tsx:183`              | Meeting detail root SafeAreaView     | `meeting-detail-screen`                                                                  |
| `src/screens/homegroup/MeetingQRCodeScreen.tsx:122`             | QR image container (`qrPlaceholder`) | `qr-code-image`                                                                          |
| `src/components/meetings/MeetingForm.tsx:94,122,159`            | Name, format, location-name inputs   | `meeting-form-name-input`, `meeting-form-format-input`, `meeting-form-location-input`    |
| `src/components/meetings/MeetingForm.tsx:132`                   | Online meeting Switch                | `meeting-form-online-switch`                                                             |
| `src/screens/homegroup/HandoffConfirmationScreen.tsx:470-472`   | Complete Handoff button              | `handoff-complete-button`                                                                |
| `src/screens/homegroup/HandoffRequestScreen.tsx:334-336`        | Accept Role button                   | `handoff-accept-button`                                                                  |
| `src/screens/homegroup/GroupTreasuryScreen.tsx:522,557`         | Pending / accepted handoff cards     | `handoff-pending-card-${id}`, `handoff-accepted-card-${id}`                              |
| `src/components/chat/ChatMediaPickerScreen.tsx:412-414`         | Media options                        | `media-option-camera`, `media-option-library`, `media-option-document`                   |
| `src/components/chat/ChatMediaPickerScreen.tsx:382-384`         | Preview Send button                  | `media-preview-send-button`                                                              |
| `src/screens/homegroup/GroupChatScreen.tsx:952-959`             | Message timestamp Text               | `chat-message-time-${item.id}`                                                           |
