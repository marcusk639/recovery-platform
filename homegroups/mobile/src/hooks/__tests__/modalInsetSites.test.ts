/**
 * Every Modal is reviewed for Android edge-to-edge (RN 0.88 upgrade, Task 10).
 *
 * Android draws every RN Modal under the status and navigation bars. A modal
 * whose content reaches a screen edge (a bottom sheet, a full-screen page or
 * viewer) takes the insets from useModalInsets(). The files below don't, each
 * for the reason given; a new Modal file fails this test until it does one or
 * the other.
 */
import * as fs from 'fs';
import * as path from 'path';

const CENTERED = 'centered dialog, clear of both system bars';
const SAC_ROOT =
  'full-screen, react-native-safe-area-context SafeAreaView root pads itself';

const REVIEWED_WITHOUT_INSETS: Record<string, string> = {
  'components/announcement/AnnouncementDetail.tsx': CENTERED,
  'components/announcement/AnnouncementList.tsx':
    'bottom sheet, but AnnouncementList is rendered by no navigator',
  'components/common/DatePicker.tsx': CENTERED,
  'components/groups/EnterInviteCodeModal.tsx': CENTERED,
  'components/groups/GroupInviteModal.tsx': CENTERED,
  'components/groups/GroupMemberDetailModal.tsx': CENTERED,
  'components/groups/GroupSwitcherModal.tsx': SAC_ROOT,
  'components/groups/TimePicker.tsx': 'the Modal renders on iOS only',
  'components/groups/search/LocationPickerModal.tsx': SAC_ROOT,
  'components/groups/places/PlaceSearchModal.tsx': SAC_ROOT,
  'components/payments/AdminValuePropModal.tsx': SAC_ROOT,
  'components/payments/AskAdminUpgradeModal.tsx': CENTERED,
  'components/payments/SubscriptionWebView.tsx': SAC_ROOT,
  'components/service-positions/AssignMemberModal.tsx': CENTERED,
  'components/subscription/FeatureTooltip.tsx': CENTERED,
  'screens/admin/AdminPanelScreen.tsx': CENTERED,
  'screens/homegroup/GroupAnnouncementDetailsScreen.tsx': CENTERED,
  'screens/homegroup/GroupSponsorsScreen.tsx': CENTERED,
  'screens/homegroup/groupMilestones/RecordMilestoneModal.tsx': CENTERED,
  'screens/homegroup/groupMilestones/ShareCardModal.tsx': CENTERED,
  'screens/homegroup/groupOverview/ClaimGroupModal.tsx': CENTERED,
  'screens/homegroup/groupOverview/StripeSetupModal.tsx': CENTERED,
  'screens/homegroup/groupTreasury/PrudentReserveModal.tsx': CENTERED,
  'screens/meetings/meetingScreen/LocationPickerModal.tsx': SAC_ROOT,
  'screens/profile/profileManagement/DeleteAccountModal.tsx': CENTERED,
};

const SRC = path.resolve(__dirname, '..', '..');

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(full);
    }
    return entry.name.endsWith('.tsx') ? [full] : [];
  });

const modalFiles = sourceFiles(SRC)
  .filter(file => /<Modal\b/.test(fs.readFileSync(file, 'utf8')))
  .map(file => path.relative(SRC, file));

it('every Modal file uses useModalInsets or is reviewed without it', () => {
  const unreviewed = modalFiles.filter(
    file =>
      !REVIEWED_WITHOUT_INSETS[file] &&
      !/\buseModalInsets\(\)/.test(
        fs.readFileSync(path.join(SRC, file), 'utf8'),
      ),
  );

  expect(unreviewed).toEqual([]);
});

it('lists no reviewed file that is gone or now uses the insets', () => {
  const stale = Object.keys(REVIEWED_WITHOUT_INSETS).filter(
    file =>
      !modalFiles.includes(file) ||
      /\buseModalInsets\(\)/.test(
        fs.readFileSync(path.join(SRC, file), 'utf8'),
      ),
  );

  expect(stale).toEqual([]);
});
