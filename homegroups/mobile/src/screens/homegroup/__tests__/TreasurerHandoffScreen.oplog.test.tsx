/**
 * TreasurerHandoffScreen's reads, listener and handoff callables against the
 * normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * screen moves to the modular API.
 */
import React from 'react';
import {Alert, AlertButton} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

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
  useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'Test Group'},
    name: 'TreasurerHandoff',
  }),
}));
jest.mock('../../../store', () => ({
  useAppSelector: (selector: (state: object) => unknown) => selector({}),
  useAppDispatch: () => jest.fn(),
}));
jest.mock('../../../store/slices/groupsSlice', () => ({
  selectGroupById: () => ({id: 'g1', name: 'Test Group', treasurers: ['u1']}),
  fetchGroupById: jest.fn(() => ({type: 'groups/fetchById'})),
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
import TreasurerHandoffScreen from '../TreasurerHandoffScreen';

const textOf = (node: ReactTestInstance): string =>
  node.children.map(c => (typeof c === 'string' ? c : textOf(c))).join('');

/** Presses the nearest pressable ancestor of the Text that reads `label`. */
const press = async (tree: renderer.ReactTestRenderer, label: string) => {
  const text = tree.root.find(
    n => (n.type as unknown) === 'Text' && textOf(n) === label,
  );
  let node: ReactTestInstance | null = text;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  await act(async () => {
    await node!.props.onPress();
  });
};

/** Confirms the last Alert by pressing its button named `label`. */
const confirm = async (label: string) => {
  const calls = (Alert.alert as jest.Mock).mock.calls;
  const buttons: AlertButton[] = calls[calls.length - 1][2];
  await act(async () => {
    await buttons.find(b => b.text === label)!.onPress!();
  });
};

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TreasurerHandoffScreen />);
  });
  await act(async () => {});
  return tree!;
};

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  seedDoc('members/m2', {groupId: 'g1', userId: 'u2', name: 'Sam'});
  seedDoc('users/u2', {displayName: 'Sam'});
});

afterEach(() => {
  jest.restoreAllMocks();
  setCurrentUser(null);
});

it('loads the members and their names, and listens to the group', async () => {
  seedDoc('groups/g1', {name: 'Test Group'});

  await render();

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'members',
      constraints: [['where', 'groupId', '==', 'g1']],
    },
    {op: 'listen', path: 'groups/g1'},
    {op: 'get', path: 'users/u2'},
  ]);
});

it('the treasurer initiates a handoff to the chosen member with a message', async () => {
  seedDoc('groups/g1', {name: 'Test Group'});
  const tree = await render();

  await press(tree, 'Sam');
  await act(async () => {
    tree.root
      .findByProps({placeholder: 'Add a message (optional)'})
      .props.onChangeText('  Thanks  ');
  });
  resetOpLog();
  await press(tree, 'Initiate Transfer');
  await confirm('Transfer');

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'initiateTreasurerHandoff',
      data: {groupId: 'g1', toUserId: 'u2', message: 'Thanks'},
    },
  ]);
});

describe('with a handoff pending to the signed-in member', () => {
  beforeEach(() => {
    seedDoc('groups/g1', {
      pendingTreasurerHandoff: {
        fromUserId: 'u9',
        fromUserName: 'Outgoing',
        toUserId: 'u1',
        toUserName: 'Me',
      },
    });
  });

  it('accepting completes the handoff for the group', async () => {
    const tree = await render();
    resetOpLog();

    await press(tree, 'Accept Role');
    await confirm('Accept');

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'completeTreasurerHandoff', data: {groupId: 'g1'}},
    ]);
  });

  it('declining cancels the handoff for the group', async () => {
    const tree = await render();
    resetOpLog();

    await press(tree, 'Decline');
    await confirm('Decline');

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'cancelTreasurerHandoff', data: {groupId: 'g1'}},
    ]);
  });
});

it('the initiator cancels a handoff still waiting for an answer', async () => {
  seedDoc('groups/g1', {
    pendingTreasurerHandoff: {
      fromUserId: 'u1',
      fromUserName: 'Me',
      toUserId: 'u2',
      toUserName: 'Sam',
    },
  });
  const tree = await render();
  resetOpLog();

  await press(tree, 'Cancel Transfer');
  await confirm('Yes, Cancel');

  expect(getOpLog()).toEqual([
    {op: 'call', path: 'cancelTreasurerHandoff', data: {groupId: 'g1'}},
  ]);
});
