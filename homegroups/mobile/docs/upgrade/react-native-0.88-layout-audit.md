# React Native 0.88 layout audit (Task 10)

Edge-to-edge, layout and keyboard audit of `homegroups/mobile` after the RN 0.72.9 → 0.88.2 upgrade. One row per file in the
Task 1 inventories (KeyboardAvoidingView 23, Modal 43, `width: '100%'` 30, negative `zIndex` 2). No `fontSize` is computed
from layout anywhere in `src`, so the size-0-before-layout crash pattern does not apply.

## How this was checked

- **Static:** every row was read against RN 0.88.2's own sources (Modal edge-to-edge, KeyboardAvoidingView frame math,
  safe-area-context in modals). Full evidence per row: the Task 10 static audit in the upgrade ledger.
- **Devices** (Debug builds against `homegroups-e2e`, `npm run e2e:guard` passing on both platforms): Pixel 7 emulators
  at API 34 and API 36 with 3-button navigation (the tallest bar), and an iPhone 17 Pro simulator on iOS 27. Walked:
  onboarding, limited mode, AuthModal (with keyboard), group list, Enter Invite Code modal (with keyboard), group
  overview, invite sheet, group chat (with keyboard).

## Found on devices, outside the inventory

| Finding                                                                                                                         | Platform                                                        | Fix                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------- |
| Android Debug crashed at start: Crashlytics build ID missing (RNFirebase 26 SDK)                                                | Android                                                         | Crashlytics Gradle plugin (2d1d74fa)           |
| Android Debug could not load the bundle from Metro (cleartext blocked by the network security config; pre-existing)             | Android                                                         | debug-only network security config (a87e7ab4)  |
| Onboarding Skip and Back under the status bar; Skip not tappable (Yoga 3 positions absolute children from the padding box edge) | Android (fix moves iOS too: from a fixed 60pt to the inset + 8) | `insets.top + 8` (02c176bc)                    |
| Tab bar under the navigation bar; limited-mode banner and OfflineBanner under the status bar; status-bar icons white on white   | Android                                                         | insets on Android, root `StatusBar` (ae711204) |
| Invite sheet collapsed to its title (`flex: 1` body in a sheet with only `maxHeight`)                                           | both                                                            | `flexShrink: 1` (db8e3e96)                     |
| Meetings tab filter chips drawn as tall boxes (horizontal ScrollView took extra height; chips stretched)                        | both                                                            | `flexGrow: 0` rows, centred chips              |

## Decision for the brief's Step 2

Core `KeyboardAvoidingView` works inside a Modal on Android (Enter Invite Code modal and AuthModal keep their fields above
the keyboard on API 34 and 36), so no keyboard library is added. Regroup's keyboard-controller migration is not carried over.

## Open items

- iOS keyboard, with the simulator's hardware keyboard disconnected: the group chat composer and the Enter Invite
  Code modal stay above the software keyboard. Other iOS keyboard screens were not walked; their iOS props are
  unchanged by these fixes.
- MeetingModal's sheet has a fixed height (80% of the screen); it got the bottom inset but no keyboard avoidance.
  Check its form with the keyboard on a device.
- Other horizontal ScrollViews (MeetingTypeSelector, GroupMilestones, MyRecoveryJourney, SobrietyTracker) may stretch
  the same way as the Meetings tab chips; check them on a device.
- Rows whose result reads "Not changed; static audit CD" (check on device) were not walked individually.

## Inventory

Result counts: fixed 29, OK 40 (static OK or OK on device), not changed and still to check on a device 29.

| File (under `src/`)                                   | Pattern         | Result                                                                                                               | Fix                                 |
| ----------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| components/announcement/AnnouncementList.tsx          | KAV             | Not changed; static audit OK                                                                                         | none                                |
| components/groups/EnterInviteCodeModal.tsx            | KAV             | OK on device (API 34, API 36): fields stay above the keyboard                                                        | none                                |
| components/moderation/ReportContentModal.tsx          | KAV             | Not changed; static audit CD                                                                                         | none                                |
| components/onboarding/AuthModal.tsx                   | KAV             | OK on device (API 34, API 36): fields stay above the keyboard                                                        | none                                |
| components/treasury/EditTransactionModal.tsx          | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/auth/ForgotPasswordScreen.tsx                 | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/auth/LoginScreen.tsx                          | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/auth/RegisterScreen.tsx                       | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/AddGroupResourceScreen.tsx          | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/homegroup/AddTransactionScreen.tsx            | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/CreateConscienceVoteScreen.tsx      | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/CreateGroupScreen.tsx               | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/GroupChatScreen.tsx                 | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/homegroup/GroupDonationScreen.tsx             | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/MeetingChecklistScreen.tsx          | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/PaymentLinksSetupScreen.tsx         | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/PostGroupDailyThoughtScreen.tsx     | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/homegroup/SponsorChatScreen.tsx               | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/messages/DirectMessageScreen.tsx              | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/profile/ContributeLiteratureScreen.tsx        | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/profile/GratitudeJournalScreen.tsx            | KAV             | Broken on Android: behavior undefined, keyboard covered the input (device: GroupChat composer, API 36)               | `useKeyboardAvoidance()` (ca7399be) |
| screens/profile/ProfileManagementScreen.tsx           | KAV             | Not changed; static audit CD                                                                                         | none                                |
| screens/profile/ProfileScreen.tsx                     | KAV             | Not changed; static audit CD                                                                                         | none                                |
| components/announcement/AnnouncementDetail.tsx        | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/announcement/AnnouncementList.tsx          | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/chat/ImageViewer.tsx                       | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| components/common/DatePicker.tsx                      | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/groups/EnterInviteCodeModal.tsx            | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/groups/GroupInviteModal.tsx                | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/groups/GroupMemberDetailModal.tsx          | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/groups/GroupSwitcherModal.tsx              | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/groups/TimePicker.tsx                      | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/groups/search/LocationPickerModal.tsx      | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/invites/InviteShareSheet.tsx               | Modal           | Broken on Android: drawn under the system bars (device: AuthModal close button; invite sheet collapsed to its title) | `useModalInsets()` (db8e3e96)       |
| components/meetings/MeetingModal.tsx                  | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| components/moderation/ReportContentModal.tsx          | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| components/onboarding/AuthModal.tsx                   | Modal           | Broken on Android: drawn under the system bars (device: AuthModal close button; invite sheet collapsed to its title) | `useModalInsets()` (0b5a65c5)       |
| components/onboarding/GroupNotFoundModal.tsx          | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| components/payments/AdminValuePropModal.tsx           | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/payments/AskAdminUpgradeModal.tsx          | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/payments/SubscriptionWebView.tsx           | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/service-positions/AssignMemberModal.tsx    | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/subscription/FeatureTooltip.tsx            | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/treasury/EditTransactionModal.tsx          | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/admin/AdminPanelScreen.tsx                    | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| screens/homegroup/AddEditServicePositionScreen.tsx    | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/BusinessMeetingDetailScreen.tsx     | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/CreateEditBusinessMeetingScreen.tsx | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupAnnouncementDetailsScreen.tsx  | Modal           | Not changed; static audit OK (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| screens/homegroup/GroupAnnouncementsScreen.tsx        | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupChatScreen.tsx                 | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupDonationScreen.tsx             | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupMembersScreen.tsx              | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupMilestonesScreen.tsx           | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| screens/homegroup/GroupOverviewScreen.tsx             | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| screens/homegroup/GroupScheduleScreen.tsx             | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupSearchScreen.tsx               | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/GroupSponsorsScreen.tsx             | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| screens/homegroup/GroupTreasuryScreen.tsx             | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| screens/homegroup/HandoffConfirmationScreen.tsx       | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/ManageAgendaScreen.tsx              | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/homegroup/ManageRecurringScreen.tsx           | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/intergroup/FacilityDashboardScreen.tsx        | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/meetings/MeetingScreen.tsx                    | Modal           | Static audit BL: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/moderation/ReportDetailScreen.tsx             | Modal           | Static audit CD: content reaches a screen edge under the system bars                                                 | `useModalInsets()` (0b5a65c5)       |
| screens/profile/ProfileManagementScreen.tsx           | Modal           | Not changed; static audit CD (reviewed in modalInsetSites.test.ts)                                                   | none                                |
| components/announcement/AnnouncementDetail.tsx        | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/chat/ChatMediaPickerScreen.tsx             | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/chat/ImageViewer.tsx                       | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/chat/MessageBubble.tsx                     | `width: '100%'` | Not changed; static audit CD                                                                                         | none                                |
| components/common/Button.tsx                          | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/common/DatePicker.tsx                      | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/groups/TimePicker.tsx                      | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/onboarding/GroupPreviewCard.tsx            | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/payments/AskAdminUpgradeModal.tsx          | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| components/treasury/EditTransactionModal.tsx          | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/admin/AdminPanelScreen.tsx                    | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/auth/LandingScreen.tsx                        | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/auth/LoginScreen.tsx                          | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/auth/RegisterScreen.tsx                       | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/AddTransactionScreen.tsx            | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/EditMeetingMinutesScreen.tsx        | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupChatScreen.tsx                 | `width: '100%'` | Not changed; static audit CD                                                                                         | none                                |
| screens/homegroup/GroupListScreen.tsx                 | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupMilestonesScreen.tsx           | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupOverviewScreen.tsx             | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupScheduleScreen.tsx             | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupSponsorsScreen.tsx             | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupTreasuryScreen.tsx             | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/HandoffRequestScreen.tsx            | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/TreasurerHandoffScreen.tsx          | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/meetings/MeetingScreen.tsx                    | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/onboarding/OnboardingSlide.tsx                | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/profile/CheckInStreakScreen.tsx               | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/profile/ProfileManagementScreen.tsx           | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/profile/SobrietyTrackerScreen.tsx             | `width: '100%'` | Not changed; static audit OK                                                                                         | none                                |
| screens/homegroup/GroupChatScreen.tsx                 | zIndex -1       | Not changed; static audit CD (low)                                                                                   | none                                |
| components/chat/ReactionPicker.tsx                    | zIndex -1       | Not changed; static audit CD (low)                                                                                   | none                                |
