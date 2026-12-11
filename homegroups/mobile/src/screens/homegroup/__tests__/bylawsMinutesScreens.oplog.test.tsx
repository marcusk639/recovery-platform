/**
 * The bylaws and meeting-minutes screens against the normalized Firebase
 * operation log: EditBylaws (load, saveBylawDraft), GroupBylaws (bylaw and
 * version history), EditMeetingMinutes (load, secretary prefill,
 * saveMeetingMinutes), MeetingMinutes (load, approveMeetingMinutes) and
 * MinutesArchive (meetings, then each minutes record).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * governance): written and passing on the namespaced API, and must pass
 * unchanged after these screens move to the modular API.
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
    setOptions: jest.fn(),
    goBack: jest.fn(),
  }),
  useRoute: () => ({
    params: {
      groupId: 'g1',
      groupName: 'G',
      businessMeetingId: 'm1',
      meetingDate: '2026-11-01T19:00:00.000Z',
    },
  }),
}));
jest.mock('../../../store', () => ({
  useAppSelector: () => ({id: 'g1', admins: ['u1']}),
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: jest.fn(),
}));
jest.mock('../../../services/reports/BylawsReportService', () => ({
  BylawsReportService: {},
}));
jest.mock('../../../services/reports/MeetingMinutesReportService', () => ({
  MeetingMinutesReportService: {},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import EditBylawsScreen from '../EditBylawsScreen';
import EditMeetingMinutesScreen from '../EditMeetingMinutesScreen';
import GroupBylawsScreen from '../GroupBylawsScreen';
import MeetingMinutesScreen from '../MeetingMinutesScreen';
import MinutesArchiveScreen from '../MinutesArchiveScreen';

const RECORD = 'business_meetings/m1/minutes/record';

const mount = async (element: React.ReactElement) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.find(n => n.props.testID === id && n.props.onPress !== undefined);

const press = async (tree: renderer.ReactTestRenderer, id: string) => {
  await act(async () => {
    await byTestId(tree, id).props.onPress();
  });
};

/** Presses the confirming (last) button of the most recent Alert. */
const confirmAlert = async () => {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  const buttons = calls[calls.length - 1][2];
  await act(async () => {
    await buttons[buttons.length - 1].onPress();
  });
};

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('EditBylawsScreen reads the bylaw, then saves a draft by callable', async () => {
  const tree = await mount(<EditBylawsScreen />);
  const input = tree.root.find(n => n.props.testID === 'bylaw-content-input');
  await act(async () => {
    input.props.onChangeText('  Rule one  ');
  });
  await press(tree, 'save-draft-button');

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'group_bylaws/g1'},
    {
      op: 'call',
      path: 'saveBylawDraft',
      data: {
        groupId: 'g1',
        title: 'Home Group Guidelines',
        content: 'Rule one',
      },
    },
  ]);
});

it('GroupBylawsScreen reads versions newest id first, only when a bylaw exists', async () => {
  await mount(<GroupBylawsScreen />);
  seedDoc('group_bylaws/g1', {title: 'T', content: 'C', status: 'ratified'});
  await mount(<GroupBylawsScreen />);

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'group_bylaws/g1'},
    {op: 'get', path: 'group_bylaws/g1'},
    {
      op: 'getDocs',
      path: 'group_bylaws/g1/versions',
      constraints: [['orderBy', '__name__', 'desc']],
    },
  ]);
});

it('EditMeetingMinutesScreen prefills the secretary when no minutes exist', async () => {
  await mount(<EditMeetingMinutesScreen />);

  expect(getOpLog()).toEqual([
    {op: 'get', path: RECORD},
    {op: 'get', path: 'users/u1'},
  ]);
});

it('EditMeetingMinutesScreen saves the loaded minutes by callable', async () => {
  seedDoc(RECORD, {
    chair: 'Pat',
    secretary: 'Sam',
    attendanceCount: 8,
    memberQuorum: true,
    openedAt: '7:00',
    treasuryReport: {
      openingBalance: 100,
      collection7thTradition: 20,
      expenses: 5,
      closingBalance: 115,
      prudentReserve: 50,
      notes: 'ok',
    },
    agendaItems: [],
    decisions: [],
  });

  const tree = await mount(<EditMeetingMinutesScreen />);
  await press(tree, 'save-minutes-button');

  expect(getOpLog()).toEqual([
    {op: 'get', path: RECORD},
    {
      op: 'call',
      path: 'saveMeetingMinutes',
      data: {
        businessMeetingId: 'm1',
        groupId: 'g1',
        minutes: {
          chair: 'Pat',
          secretary: 'Sam',
          attendanceCount: 8,
          memberQuorum: true,
          openedAt: '7:00',
          openingPrayer: true,
          closingPrayer: true,
          treasuryReport: {
            openingBalance: 100,
            collection7thTradition: 20,
            expenses: 5,
            closingBalance: 115,
            prudentReserve: 50,
            notes: 'ok',
          },
          agendaItems: [],
          decisions: [],
        },
      },
    },
  ]);
});

it('MeetingMinutesScreen approves a draft by callable, then reloads', async () => {
  seedDoc(RECORD, {status: 'draft', chair: 'Pat', agendaItems: []});

  const tree = await mount(<MeetingMinutesScreen />);
  await press(tree, 'approve-minutes-button');
  await confirmAlert();

  expect(getOpLog()).toEqual([
    {op: 'get', path: RECORD},
    {
      op: 'call',
      path: 'approveMeetingMinutes',
      data: {businessMeetingId: 'm1', groupId: 'g1'},
    },
    {op: 'get', path: RECORD},
  ]);
});

it('MinutesArchiveScreen reads meetings newest first, then each record', async () => {
  seedDoc('business_meetings/m1', {groupId: 'g1', date: Timestamp.now()});
  seedDoc('business_meetings/m2', {
    groupId: 'g1',
    date: Timestamp.fromMillis(1_000),
  });

  await mount(<MinutesArchiveScreen />);

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'business_meetings',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'date', 'desc'],
      ],
    },
    {op: 'get', path: RECORD},
    {op: 'get', path: 'business_meetings/m2/minutes/record'},
  ]);
});
