/**
 * The group-conscience and report screens against the normalized Firebase
 * operation log: GroupConscience (votes query, cast and close callables),
 * CreateConscienceVote, IntergroupReportHistory, IntergroupReport (read,
 * generate, save draft, mark submitted).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * governance and reports): written and passing on the namespaced API, and
 * must pass unchanged after these screens move to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {format} from 'date-fns';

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
    params: {groupId: 'g1', groupName: 'G', reportMonth: '2026-11'},
  }),
}));
jest.mock('../../../store', () => ({
  useAppSelector: () => ({id: 'g1', admins: ['u1']}),
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: jest.fn(),
}));
jest.mock('../../../services/reports/IntergroupReportService', () => ({
  IntergroupReportService: {},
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
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import CreateConscienceVoteScreen from '../CreateConscienceVoteScreen';
import GroupConscienceScreen from '../GroupConscienceScreen';
import IntergroupReportHistoryScreen from '../IntergroupReportHistoryScreen';
import IntergroupReportScreen from '../IntergroupReportScreen';

const TS = {__ts: expect.any(Number)};
const REPORT = 'intergroup_reports/g1_2026-11';

const mount = async (element: React.ReactElement) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};

const press = async (tree: renderer.ReactTestRenderer, id: string) => {
  const node = tree.root.find(
    n => n.props.testID === id && n.props.onPress !== undefined,
  );
  await act(async () => {
    await node.props.onPress();
  });
};

const type = async (
  tree: renderer.ReactTestRenderer,
  id: string,
  v: string,
) => {
  const input = tree.root.find(
    n => n.props.testID === id && n.props.onChangeText,
  );
  await act(async () => {
    input.props.onChangeText(v);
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

it('GroupConscienceScreen loads votes, casts and closes by callable', async () => {
  seedDoc('group_conscience_votes/v1', {
    groupId: 'g1',
    title: 'Paint the hall',
    options: ['Yes', 'No'],
    status: 'open',
    openedAt: Timestamp.now(),
    votes: {},
  });
  const votesQuery = {
    op: 'getDocs',
    path: 'group_conscience_votes',
    constraints: [
      ['where', 'groupId', '==', 'g1'],
      ['orderBy', 'openedAt', 'desc'],
    ],
  };

  const tree = await mount(<GroupConscienceScreen />);
  await press(tree, 'option-v1-Yes');
  await press(tree, 'close-vote-v1');
  await confirmAlert();

  expect(getOpLog()).toEqual([
    votesQuery,
    {
      op: 'call',
      path: 'castConscienceVote',
      data: {voteId: 'v1', option: 'Yes'},
    },
    votesQuery,
    {op: 'call', path: 'closeConscienceVote', data: {voteId: 'v1'}},
    votesQuery,
  ]);
});

it('CreateConscienceVoteScreen sends the trimmed vote by callable', async () => {
  const tree = await mount(<CreateConscienceVoteScreen />);
  await type(tree, 'vote-title-input', ' Paint ');
  await type(tree, 'vote-description-input', 'Blue?');
  await type(tree, 'vote-quorum-input', '3');
  await press(tree, 'create-vote-submit-button');

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'createConscienceVote',
      data: {
        groupId: 'g1',
        title: 'Paint',
        options: ['Yes', 'No', 'Abstain'],
        description: 'Blue?',
        quorumRequired: 3,
      },
    },
  ]);
});

it('IntergroupReportHistoryScreen loads reports, then generates this month', async () => {
  seedCall('generateIntergroupReport', {reportId: 'r1', reportData: {}});

  const tree = await mount(<IntergroupReportHistoryScreen />);
  await press(tree, 'intergroup-history-generate-btn');

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'intergroup_reports',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'reportMonth', 'desc'],
      ],
    },
    {
      op: 'call',
      path: 'generateIntergroupReport',
      data: {groupId: 'g1', reportMonth: format(new Date(), 'yyyy-MM')},
    },
  ]);
});

describe('IntergroupReportScreen', () => {
  const report = {
    status: 'draft',
    gsrName: 'Pat',
    numberOfMeetingsHeld: 4,
    averageAttendance: 10,
    totalSeventhTraditionCollected: 50,
  };
  const edited = {
    gsrName: 'Pat',
    numberOfMeetingsHeld: 4,
    averageAttendance: 10,
    totalSeventhTraditionCollected: 50,
    updatedAt: TS,
  };

  it('reads the month report, then generates it by callable', async () => {
    seedCall('generateIntergroupReport', {reportId: 'r1', reportData: report});

    const tree = await mount(<IntergroupReportScreen />);
    await press(tree, 'intergroup-report-generate-btn');

    expect(getOpLog()).toEqual([
      {op: 'get', path: REPORT},
      {
        op: 'call',
        path: 'generateIntergroupReport',
        data: {groupId: 'g1', reportMonth: '2026-11'},
      },
    ]);
  });

  it('saves the draft, then marks it submitted, re-reading after each', async () => {
    seedDoc(REPORT, report);

    const tree = await mount(<IntergroupReportScreen />);
    await press(tree, 'intergroup-report-save-draft-btn');
    await press(tree, 'intergroup-report-submit-btn');
    await confirmAlert();

    expect(getOpLog()).toEqual([
      {op: 'get', path: REPORT},
      {op: 'update', path: REPORT, data: edited},
      {op: 'get', path: REPORT},
      {op: 'update', path: REPORT, data: {...edited, status: 'submitted'}},
      {op: 'get', path: REPORT},
    ]);
  });
});
