/**
 * Every screen's SafeAreaView (react-native-safe-area-context) pads only the
 * edges no navigator already covers (RN 0.88 upgrade, found by the Maestro runs).
 *
 * Its insets are relative to the app-root SafeAreaProvider, not to the view, so
 * the default (all four edges) re-adds the status bar under a stack header and
 * the navigation bar or home indicator above the tab bar: a blank band at the
 * top and bottom of the screen on both platforms. A new screen file that uses
 * SafeAreaView fails this test until it is listed below.
 */
import * as fs from 'fs';
import * as path from 'path';

import {TAB_ROOT_EDGES, UNDER_HEADER_EDGES} from '../safeAreaEdges';

// Stack screens with a header, inside the tab navigator.
const UNDER_HEADER = [
  'homegroup/AddGroupResourceScreen.tsx',
  'homegroup/AddTransactionScreen.tsx',
  'homegroup/AssignChairpersonScreen.tsx',
  'homegroup/BusinessMeetingsListScreen.tsx',
  'homegroup/CreateGroupScreen.tsx',
  'homegroup/GroupAnnouncementDetailsScreen.tsx',
  'homegroup/GroupAnnouncementsScreen.tsx',
  'homegroup/GroupChatInfoScreen.tsx',
  'homegroup/GroupChatScreen.tsx',
  'homegroup/GroupDonationScreen.tsx',
  'homegroup/GroupEditDetailsScreen.tsx',
  'homegroup/GroupLiteratureBookmarksScreen.tsx',
  'homegroup/GroupMembersScreen.tsx',
  'homegroup/GroupResourceLibraryScreen.tsx',
  'homegroup/GroupServicePositionsScreen.tsx',
  'homegroup/GroupTreasuryScreen.tsx',
  'homegroup/HandoffConfirmationScreen.tsx',
  'homegroup/HandoffHistoryScreen.tsx',
  'homegroup/HandoffRequestScreen.tsx',
  'homegroup/InitiateHandoffScreen.tsx',
  'homegroup/MeetingQRCodeScreen.tsx',
  'homegroup/MeetingTopicsScreen.tsx',
  'homegroup/PostGroupDailyThoughtScreen.tsx',
  'homegroup/SavedTreasuryReportsScreen.tsx',
  'homegroup/TreasurerHandoffScreen.tsx',
  'homegroup/TreasuryReportScreen.tsx',
  'homegroup/groupDonation/CardPaymentForm.tsx',
  'homegroup/groupDonation/SuccessView.tsx',
  'meetings/MeetingDetailScreen.tsx',
  'messages/DirectMessageScreen.tsx',
  'messages/UnifiedInboxScreen.tsx',
  'moderation/ModerationQueueScreen.tsx',
  'moderation/ReportDetailScreen.tsx',
  'moderation/UserBansScreen.tsx',
  'onboarding/AdminValuePropScreen.tsx',
  'profile/ContributeLiteratureScreen.tsx',
  'profile/DailyReflectionScreen.tsx',
  'profile/LiteratureDetailScreen.tsx',
  'profile/LiteratureIndexScreen.tsx',
  'profile/SobrietyCalculatorScreen.tsx',
  'profile/StepTrackerScreen.tsx',
];

// Inside the tab navigator with no stack header: the screen pads the top itself.
const TAB_ROOT = [
  'admin/AdminPanelScreen.tsx',
  'homegroup/GroupListScreen.tsx',
  'homegroup/GroupSearchScreen.tsx',
  'homegroup/MemberDetailScreen.tsx',
  'meetings/MeetingFinderScreen.tsx',
  'profile/CheckInStreakScreen.tsx',
  'profile/ProfileManagementScreen.tsx',
  'profile/ProfileScreen.tsx',
  'profile/SobrietyTrackerScreen.tsx',
];

// No header and no tab bar: every edge, the default.
const FULL_SCREEN = [
  'announcements/AnnouncementsScreen.tsx',
  'auth/ForgotPasswordScreen.tsx',
  'auth/LandingScreen.tsx',
  'auth/LoginScreen.tsx',
  'auth/RegisterScreen.tsx',
  'meetings/MeetingScreen.tsx',
  'meetings/meetingScreen/LocationPickerModal.tsx',
  'onboarding/OnboardingScreen.tsx',
];

const SCREENS = path.resolve(__dirname, '..', '..', 'screens');

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(full);
    }
    return entry.name.endsWith('.tsx') ? [full] : [];
  });

const read = (file: string) =>
  fs.readFileSync(path.join(SCREENS, file), 'utf8');

const usesSafeAreaView = (source: string) =>
  /import\s*\{[^}]*\bSafeAreaView\b[^}]*\}\s*from\s*'react-native-safe-area-context'/.test(
    source,
  );

// The props of every <SafeAreaView ...> opening tag. A `>` that ends an arrow
// (`=>`) doesn't close the tag.
const openingTags = (source: string): string[] =>
  source
    .split('<SafeAreaView')
    .slice(1)
    .map(rest => rest.slice(0, rest.search(/[^=]>/) + 1));

const safeAreaFiles = sourceFiles(SCREENS)
  .map(file => path.relative(SCREENS, file))
  .filter(file => usesSafeAreaView(read(file)));

it('pads only the left and right edges of a screen under a header', () => {
  expect(UNDER_HEADER_EDGES).toEqual(['left', 'right']);
  const wrong = UNDER_HEADER.filter(file =>
    openingTags(read(file)).some(
      tag => !/edges=\{UNDER_HEADER_EDGES\}/.test(tag),
    ),
  );

  expect(wrong).toEqual([]);
});

it('pads the top, left and right edges of a tab screen with no header', () => {
  expect(TAB_ROOT_EDGES).toEqual(['top', 'left', 'right']);
  const wrong = TAB_ROOT.filter(file =>
    openingTags(read(file)).some(tag => !/edges=\{TAB_ROOT_EDGES\}/.test(tag)),
  );

  expect(wrong).toEqual([]);
});

it('keeps every edge on a screen with no header and no tab bar', () => {
  const wrong = FULL_SCREEN.filter(file =>
    openingTags(read(file)).some(tag => /\bedges=/.test(tag)),
  );

  expect(wrong).toEqual([]);
});

it('lists every screen that uses SafeAreaView, and no other file', () => {
  const listed = [...UNDER_HEADER, ...TAB_ROOT, ...FULL_SCREEN].sort();

  expect(listed).toEqual([...safeAreaFiles].sort());
});
