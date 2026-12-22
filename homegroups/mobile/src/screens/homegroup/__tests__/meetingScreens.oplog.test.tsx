/**
 * The meeting and milestone screens' Firebase calls against the normalized
 * operation log: EditMeetingInstanceScreen (attendance read, check-in
 * callable, step-study write), MeetingTopicsScreen (topic and favorite reads,
 * favoriteGroupTopic) and GroupMilestonesScreen (getMilestones,
 * recordMilestone).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * these screens move to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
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
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
    setOptions: jest.fn(),
  }),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'G', instanceId: 'i1'},
  }),
}));
const mockDispatch = jest.fn(() => ({unwrap: () => Promise.resolve()}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
const mockInstance = {
  id: 'i1',
  meetingId: 'mt1',
  format: 'step_study',
  currentStep: 4,
  scheduledAt: new Date(),
};
jest.mock('../../../store/slices/meetingsSlice', () => ({
  selectMeetingInstanceById: () => mockInstance,
  updateMeetingInstance: jest.fn(() => ({type: 'x'})),
  fetchUpcomingMeetingInstances: jest.fn(() => ({type: 'x'})),
}));
jest.mock('../../../store/slices/authSlice', () => ({
  selectUserData: () => ({uid: 'u1'}),
}));
jest.mock('../../../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => [{userId: 'u1', isAdmin: true}],
}));
jest.mock('react-native-html-to-pdf', () => ({generatePDF: jest.fn()}));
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
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import EditMeetingInstanceScreen from '../EditMeetingInstanceScreen';
import GroupMilestonesScreen from '../GroupMilestonesScreen';
import MeetingTopicsScreen from '../MeetingTopicsScreen';

type Tree = renderer.ReactTestRenderer;
const mount = async (element: React.ReactElement) => {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};
const press = async (node: renderer.ReactTestInstance) => {
  await act(async () => {
    await node.props.onPress();
  });
};
/** The nearest pressable ancestor of the text `label`. */
const byText = (tree: Tree, label: string) => {
  let node: renderer.ReactTestInstance | null = tree.root.find(
    n => n.props.children === label,
  );
  while (node && !node.props.onPress) {
    node = node.parent;
  }
  return node!;
};

beforeEach(() => {
  resetOpLog();
  mockInstance.scheduledAt = new Date();
  setCurrentUser({
    uid: 'u1',
    getIdTokenResult: async () => ({claims: {adminGroups: ['g1']}}),
  });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setCurrentUser(null);
  jest.restoreAllMocks();
});

describe('EditMeetingInstanceScreen', () => {
  it("reads the user's attendance, checks in with instance and group, then saves the step", async () => {
    const tree = await mount(<EditMeetingInstanceScreen />);
    await press(tree.root.findByProps({testID: 'check-in-button'}));
    await press(byText(tree, 'Save Changes'));

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1/meetingAttendance/i1'},
      {
        op: 'call',
        path: 'checkInToMeeting',
        data: {instanceId: 'i1', groupId: 'g1'},
      },
      {
        op: 'set',
        path: 'meetings/mt1',
        data: {currentStep: 4},
        options: {merge: true},
      },
    ]);
  });

  it('shows an existing check-in from the attendance record', async () => {
    seedDoc('users/u1/meetingAttendance/i1', {scheduledAt: new Date()});

    const tree = await mount(<EditMeetingInstanceScreen />);

    expect(
      tree.root.findByProps({testID: 'check-in-button'}).props.disabled,
    ).toBe(true);
  });
});

describe('MeetingTopicsScreen', () => {
  beforeEach(() => {
    seedDoc('meeting_topics/t1', {
      title: 'Acceptance',
      description: 'd',
      tags: [],
      category: 'discussion',
      isApproved: true,
      useCount: 3,
    });
  });

  it('reads approved topics by use count and the group favorites, then favorites a topic', async () => {
    const tree = await mount(<MeetingTopicsScreen />);
    await press(byText(tree, 'Use This Topic'));

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'meeting_topics',
        constraints: [
          ['where', 'isApproved', '==', true],
          ['orderBy', 'useCount', 'desc'],
          ['limit', 50],
        ],
      },
      {op: 'getDocs', path: 'groups/g1/topicFavorites', constraints: []},
      {
        op: 'call',
        path: 'favoriteGroupTopic',
        data: {groupId: 'g1', topicId: 't1', markUsed: true},
      },
    ]);
  });

  it('appends the category filter after the limit', async () => {
    const tree = await mount(<MeetingTopicsScreen />);
    resetOpLog();
    await press(byText(tree, 'Step Study'));

    expect(getOpLog()[0]).toEqual({
      op: 'getDocs',
      path: 'meeting_topics',
      constraints: [
        ['where', 'isApproved', '==', true],
        ['orderBy', 'useCount', 'desc'],
        ['limit', 50],
        ['where', 'category', '==', 'step_study'],
      ],
    });
  });
});

describe('GroupMilestonesScreen', () => {
  const doc = {
    memberId: 'g1_u2',
    userId: 'u2',
    displayName: 'Sam',
    sobrietyDate: '2025-03-20T00:00:00.000Z',
    milestones: [],
    nextMilestoneDays: 365,
  };

  it('loads milestones, then records the chip for an upcoming member', async () => {
    seedCall('getMilestones', {all: [doc], upcoming: [doc], recent: []});

    const tree = await mount(<GroupMilestonesScreen />);
    await press(tree.root.findByProps({testID: 'upcoming-milestone-g1_u2'}));
    await press(tree.root.findByProps({testID: 'record-milestone-submit'}));

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'getMilestones', data: {groupId: 'g1'}},
      {
        op: 'call',
        path: 'recordMilestone',
        data: {
          groupId: 'g1',
          memberId: 'g1_u2',
          days: 365,
          sobrietyDate: '2025-03-20',
        },
      },
      {op: 'call', path: 'getMilestones', data: {groupId: 'g1'}},
    ]);
  });
});
