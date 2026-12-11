/**
 * The invite components against the normalized Firebase operation log:
 * EnterInviteCodeModal → joinGroupByInviteCode, GroupInviteModal →
 * generateGroupInvite and sendGroupInviteEmail, InviteShareSheet →
 * generateGroupInvite, the groupInvites lookup and the share counters.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after the components move to the modular API.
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
  useNavigation: () => ({navigate: jest.fn()}),
}));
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
import EnterInviteCodeModal from '../EnterInviteCodeModal';
import GroupInviteModal from '../GroupInviteModal';
import InviteShareSheet from '../../invites/InviteShareSheet';

const press = async (tree: renderer.ReactTestRenderer, name: string) => {
  const [node] = tree.root.findAll(
    n => typeof n.props.onPress === 'function' && n.props.onPress.name === name,
  );
  await act(async () => {
    await node.props.onPress();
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

describe('EnterInviteCodeModal', () => {
  const render = async () => {
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <EnterInviteCodeModal visible onClose={jest.fn()} />,
      );
    });
    return tree!;
  };

  it('joins with the upper-cased code', async () => {
    seedCall('joinGroupByInviteCode', {
      success: true,
      groupId: 'g1',
      groupName: 'Tuesday',
    });
    const tree = await render();

    await act(async () => {
      tree.root
        .findByProps({testID: 'invite-code-input'})
        .props.onChangeText('ab-c12 3');
    });
    await act(async () => {
      await tree.root
        .findByProps({testID: 'invite-code-submit-button'})
        .props.onPress();
    });

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'joinGroupByInviteCode', data: {code: 'ABC123'}},
    ]);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Success!',
      "You've joined Tuesday!",
      expect.any(Array),
    );
  });

  it('calls nothing for a short code', async () => {
    const tree = await render();

    await act(async () => {
      tree.root
        .findByProps({testID: 'invite-code-input'})
        .props.onChangeText('abc');
    });
    await act(async () => {
      await tree.root
        .findByProps({testID: 'invite-code-submit-button'})
        .props.onPress();
    });

    expect(getOpLog()).toEqual([]);
  });
});

describe('GroupInviteModal', () => {
  it('generates the invite on open, then emails it', async () => {
    seedCall('generateGroupInvite', {code: 'XYZ789', link: 'https://l/x'});
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <GroupInviteModal
          visible
          onClose={jest.fn()}
          groupId="g1"
          groupName="G"
        />,
      );
    });

    await act(async () => {
      tree!.root.findByType(TextInput).props.onChangeText('new@example.test');
    });
    await press(tree!, 'sendEmailInvite');

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'generateGroupInvite', data: {groupId: 'g1'}},
      {
        op: 'call',
        path: 'sendGroupInviteEmail',
        data: {
          groupId: 'g1',
          inviteeEmail: 'new@example.test',
          inviteCode: 'XYZ789',
        },
      },
    ]);
  });
});

describe('InviteShareSheet', () => {
  it('generates the invite, finds its doc and counts a copied code', async () => {
    seedCall('generateGroupInvite', {code: 'XYZ789', link: 'https://l/x'});
    seedDoc('groupInvites/i1', {code: 'XYZ789', shareCount: 0});
    let tree: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <InviteShareSheet
          visible
          onClose={jest.fn()}
          groupId="g1"
          groupName="G"
        />,
      );
    });

    await act(async () => {
      await tree!.root
        .findByProps({testID: 'copy-invite-code-button'})
        .props.onPress();
    });

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'generateGroupInvite', data: {groupId: 'g1'}},
      {
        op: 'getDocs',
        path: 'groupInvites',
        constraints: [
          ['where', 'code', '==', 'XYZ789'],
          ['limit', 1],
        ],
      },
      {
        op: 'update',
        path: 'groupInvites/i1',
        data: {
          shareCount: {__fv: 'increment', n: 1},
          'shareMethods.copy_code': {__fv: 'increment', n: 1},
        },
      },
    ]);
  });
});
