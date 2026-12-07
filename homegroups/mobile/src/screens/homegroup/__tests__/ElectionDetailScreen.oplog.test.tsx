/**
 * ElectionDetailScreen against the normalized Firebase operation log: the
 * election read, the four election callables and the admin's winner
 * assignment batch (service position holder + election flag).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after the screen moves to the modular API.
 */
import React from 'react';
import {Alert, TextInput} from 'react-native';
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
  useNavigation: () => ({navigate: jest.fn(), setOptions: jest.fn()}),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'G', electionId: 'e1'},
  }),
}));
jest.mock('../../../store', () => ({
  useAppSelector: () => ({id: 'g1', admins: ['u1']}),
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: jest.fn(),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import ElectionDetailScreen from '../ElectionDetailScreen';

const SERVER_TS = {__fv: 'serverTimestamp'};
const read = {op: 'get', path: 'group_elections/e1'};
const nominee = {userId: 'u2', displayName: 'Sam', nominatedBy: 'u2'};

const render = async (election: Record<string, unknown>) => {
  seedDoc('group_elections/e1', {
    groupId: 'g1',
    positionId: 'p1',
    positionName: 'GSR',
    nominees: [nominee],
    ...election,
  });
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ElectionDetailScreen />);
  });
  return tree!;
};

const pressNamed = async (tree: renderer.ReactTestRenderer, name: string) => {
  const [node] = tree.root.findAll(
    n => typeof n.props.onPress === 'function' && n.props.onPress.name === name,
  );
  await act(async () => {
    await node.props.onPress();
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

it('nominates the signed-in user with the trimmed statement', async () => {
  const tree = await render({status: 'nominations_open'});

  await act(async () => {
    tree.root.findByType(TextInput).props.onChangeText('  I will serve ');
  });
  await pressNamed(tree, 'handleNominateSelf');

  expect(getOpLog()).toEqual([
    read,
    {
      op: 'call',
      path: 'nominateForElection',
      data: {
        electionId: 'e1',
        nomineeUserId: 'u1',
        nomineeStatement: 'I will serve',
      },
    },
    read,
  ]);
});

it('opens voting with the election and group', async () => {
  const tree = await render({status: 'nominations_open'});

  await pressNamed(tree, 'handleTransitionToVoting');
  await confirmAlert();

  expect(getOpLog()[1]).toEqual({
    op: 'call',
    path: 'openElectionVoting',
    data: {electionId: 'e1', groupId: 'g1'},
  });
});

it('casts a vote, then closes the election assigning the winner', async () => {
  const tree = await render({status: 'voting_open'});

  await act(async () => {
    await tree.root.findByProps({testID: 'vote-option-u2'}).props.onPress();
  });
  const close = tree.root.findAll(
    n =>
      typeof n.props.onPress === 'function' &&
      String(n.props.onPress).includes('handleCloseElection(true)'),
  );
  await act(async () => {
    close[0].props.onPress();
  });
  await confirmAlert();

  expect(getOpLog()).toEqual([
    read,
    {
      op: 'call',
      path: 'castElectionVote',
      data: {electionId: 'e1', nomineeUserId: 'u2'},
    },
    read,
    {
      op: 'call',
      path: 'closeElection',
      data: {electionId: 'e1', assignWinner: true},
    },
    read,
  ]);
});

it('assigns the winner to the position and flags the election in one batch', async () => {
  seedDoc('groups/g1/servicePositions/p1', {name: 'GSR'});
  const tree = await render({
    status: 'closed',
    result: {winnerId: 'u2', winnerName: 'Sam', tied: false},
  });

  await pressNamed(tree, 'handleAssignWinner');

  expect(getOpLog()).toEqual([
    read,
    {
      op: 'batch.update',
      path: 'groups/g1/servicePositions/p1',
      data: {
        currentHolderId: 'u2',
        currentHolderName: 'Sam',
        updatedAt: SERVER_TS,
      },
    },
    {
      op: 'batch.update',
      path: 'group_elections/e1',
      data: {winnerAssigned: true, updatedAt: SERVER_TS},
    },
    {op: 'batch.commit', path: ''},
    read,
  ]);
});
