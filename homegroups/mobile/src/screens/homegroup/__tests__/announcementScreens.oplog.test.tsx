/**
 * Announcement and schedule screens' direct Firebase calls against the
 * normalized operation log: GroupAnnouncementsScreen (multi-group callable),
 * GroupAnnouncementDetailsScreen (group admin read) and GroupScheduleScreen
 * (Meeting Guide export callable). Announcement CRUD itself goes through
 * AnnouncementModel (its own suite).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * these screens move to the modular API.
 */
import React from 'react';
import {Alert, Share} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
const mockSetOptions = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    setOptions: mockSetOptions,
  }),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'G', announcementId: 'a1'},
  }),
  useFocusEffect: (cb: () => void) => cb(),
}));
const mockDispatch = jest.fn(() => ({unwrap: () => Promise.resolve([])}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../../../hooks/useTrialStatus', () => ({
  useTrialStatus: () => ({isInTrial: false, isActive: true}),
}));
const mockGroups = [
  {id: 'g1', name: 'Home', admins: ['u1']},
  {id: 'g2', name: 'Other'},
];
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: () => mockGroups[0],
  selectAdminGroups: () => mockGroups,
  selectGroupsStatus: () => 'succeeded',
  fetchGroupById: jest.fn(() => ({type: 'x'})),
}));
const mockAnnouncement = {
  id: 'a1',
  title: 'T',
  content: 'C',
  isPinned: false,
  createdBy: 'u2',
  readBy: ['u1'],
  createdAt: new Date(),
  updatedAt: new Date(),
};
jest.mock('../../../store/slices/announcementsSlice', () => ({
  selectAnnouncementsByGroupId: () => [],
  selectAnnouncementById: () => mockAnnouncement,
  selectAnnouncementsStatus: () => 'succeeded',
  selectAnnouncementsError: () => null,
  fetchAnnouncementsForGroup: jest.fn(() => ({type: 'x'})),
  fetchAnnouncementById: jest.fn(() => ({type: 'x'})),
  createAnnouncement: jest.fn(() => ({type: 'x'})),
  updateAnnouncement: jest.fn(() => ({type: 'x'})),
  deleteAnnouncement: jest.fn(() => ({type: 'x'})),
}));
jest.mock('../../../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => [],
  fetchGroupMembers: jest.fn(() => ({type: 'x'})),
}));
jest.mock('../../../store/slices/meetingsSlice', () => ({
  fetchGroupMeetings: jest.fn(() => ({type: 'x'})),
  fetchUpcomingMeetingInstances: jest.fn(() => ({type: 'x'})),
  selectGroupMeetings: () => [],
  selectMeetingsStatus: () => 'succeeded',
  selectMeetingById: () => undefined,
  selectAllMeetingInstances: () => ({}),
  selectGroupMeetingInstanceIds: () => [],
  createMeeting: jest.fn(() => ({type: 'x'})),
  updateMeeting: jest.fn(() => ({type: 'x'})),
}));
jest.mock('../../../models/AnnouncementModel', () => ({
  AnnouncementModel: {markAsRead: jest.fn(() => Promise.resolve())},
}));
jest.mock(
  '../../../components/subscription/FeatureTooltip',
  () =>
    ({children}: any) =>
      children,
);
jest.mock(
  '../../../components/payments/AskAdminUpgradeModal',
  () => () => null,
);
jest.mock('../../../components/meetings/MeetingModal', () => () => null);
jest.mock('../../../components/common/LoadingOverlay', () => () => null);
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import GroupAnnouncementDetailsScreen from '../GroupAnnouncementDetailsScreen';
import GroupAnnouncementsScreen from '../GroupAnnouncementsScreen';
import GroupScheduleScreen from '../GroupScheduleScreen';

type Tree = renderer.ReactTestRenderer;
type Node = renderer.ReactTestInstance;
const mount = async (element: React.ReactElement) => {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};
const press = async (node: Node) => {
  await act(async () => {
    await node.props.onPress();
  });
};
/** The nearest pressable ancestor of `node`. */
const pressable = (node: Node) => {
  let current: Node | null = node;
  while (current && !current.props.onPress) {
    current = current.parent;
  }
  return current!;
};
const textNode = (tree: Tree, label: string) =>
  tree.root.find(n => n.type === 'Text' && n.props.children === label);

beforeEach(() => {
  resetOpLog();
  mockSetOptions.mockClear();
  setCurrentUser({uid: 'u1'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(Share, 'share').mockResolvedValue({action: 'sharedAction'});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.restoreAllMocks();
});

it('GroupAnnouncementsScreen posts to several groups through createMultiGroupAnnouncement', async () => {
  seedCall('createMultiGroupAnnouncement', {
    createdCount: 2,
    announcementIds: [],
  });
  const tree = await mount(<GroupAnnouncementsScreen />);

  await press(
    tree.root.findByProps({testID: 'group-announcements-multi-group-button'}),
  );
  await press(pressable(textNode(tree, 'Other')));
  const [, modalTitle] = tree.root.findAllByProps({
    placeholder: 'Enter announcement title',
  });
  const [, modalContent] = tree.root.findAllByProps({
    placeholder: 'Enter announcement details...',
  });
  act(() => {
    modalTitle.props.onChangeText(' Title ');
    modalContent.props.onChangeText(' Body ');
  });
  const label = tree.root.find(
    n =>
      n.type === 'Text' &&
      Array.isArray(n.props.children) &&
      n.props.children.join('') === 'Post to 2 Groups',
  );
  const submit = pressable(label);
  await press(submit);

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'createMultiGroupAnnouncement',
      data: {groupIds: ['g1', 'g2'], title: 'Title', content: 'Body'},
    },
  ]);
});

it('GroupAnnouncementDetailsScreen reads the group to decide admin rights', async () => {
  await mount(<GroupAnnouncementDetailsScreen />);

  expect(getOpLog()).toEqual([{op: 'get', path: 'groups/g1'}]);
});

it('GroupScheduleScreen exports the Meeting Guide format for the group', async () => {
  seedCall('exportMeetingGuideFormat', {
    csv: 'a,b',
    json: '[]',
    instructions: 'I',
  });
  await mount(<GroupScheduleScreen />);

  const header = await mount(mockSetOptions.mock.calls.at(-1)[0].headerRight());
  await press(
    header.root.findByProps({accessibilityLabel: 'Export for meeting guide'}),
  );

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'exportMeetingGuideFormat', data: {groupId: 'g1'}},
  ]);
  expect(Share.share).toHaveBeenCalledWith({
    message: 'I\n\n--- CSV ---\na,b',
    title: 'G - Meeting Guide Export',
  });
});
