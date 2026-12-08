/**
 * ProfileScreen and ProfileManagementScreen against the normalized Firebase
 * operation log, with authSlice's selectors and thunks stubbed.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: the check-in streak read of users/{uid} (none when
 * signed out) and the recordCheckIn callable; the signed-out redirect, the
 * email-mismatch refusal, deleteUserAccount's payload and the sign-out after
 * it, and exportUserData's payload. Photo upload (storage) is not covered.
 */
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
    setOptions: jest.fn(),
  }),
  useFocusEffect: jest.fn(),
}));
const mockDispatch = jest.fn(() => ({unwrap: () => Promise.resolve()}));
jest.mock('../../../store', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (s: unknown) => unknown) => selector(undefined),
}));
jest.mock('../../../store/slices/authSlice', () => {
  // Stable references: the screens' effects depend on them.
  const user = {uid: 'u1'};
  const userData = {uid: 'u1', displayName: 'Pat', email: 'pat@example.test'};
  const selectors: Record<string, unknown> = {
    __esModule: true,
    selectUser: () => user,
    selectUserData: () => userData,
    selectAuthStatus: () => 'succeeded',
    selectAuthError: () => null,
  };
  return new Proxy(selectors, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : (...args: unknown[]) => ({type: `auth/${key}`, args}),
  });
});
// The jest.setup.js picker mock has no __esModule flag, so its default import is an object.
jest.mock('react-native-modal-datetime-picker', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@react-native-vector-icons/ionicons/static', () => 'Icon');
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import React from 'react';
import {Alert, Text, TextInput} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import ProfileScreen from '../ProfileScreen';
import ProfileManagementScreen from '../ProfileManagementScreen';

const {
  instance,
  setCurrentUser,
} = require('../../../../__mocks__/firebase-modular/auth');

type Tree = renderer.ReactTestRenderer;

async function mount(Screen: React.ComponentType) {
  let tree: Tree;
  await act(async () => {
    tree = renderer.create(<Screen />);
  });
  return tree!;
}

async function press(tree: Tree, label: string) {
  const hits = tree.root.findAll(
    n =>
      typeof n.type !== 'string' &&
      typeof n.props.onPress === 'function' &&
      n.findAllByType(Text).some(t => t.props.children === label),
  );
  await act(async () => {
    await hits[hits.length - 1].props.onPress();
  });
}

const alertButton = async (title: string, text: string) => {
  const call = (Alert.alert as jest.Mock).mock.calls.find(c => c[0] === title);
  await act(async () => {
    await call[2].find((b: any) => b.text === text).onPress();
  });
};

beforeEach(() => {
  resetOpLog();
  setCurrentUser(null);
  mockNavigate.mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  ['log', 'warn', 'error'].forEach(k =>
    jest.spyOn(console, k as any).mockImplementation(() => {}),
  );
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ProfileScreen', () => {
  it('reads no streak when signed out', async () => {
    await mount(ProfileScreen);
    expect(getOpLog()).toEqual([]);
  });

  it('reads the streak from users/{uid}, then checks in with {}', async () => {
    setCurrentUser({uid: 'u1'});
    seedDoc('users/u1', {
      checkInStreak: {currentStreak: 3, longestStreak: 9, lastCheckInDate: 'x'},
    });
    seedCall('recordCheckIn', {
      currentStreak: 4,
      longestStreak: 9,
      lastCheckInDate: 'y',
      isNewDay: true,
    });
    const tree = await mount(ProfileScreen);

    await press(tree, 'Check In Today');

    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1'},
      {op: 'call', path: 'recordCheckIn', data: {}},
    ]);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Day 4!',
      "You're on a 4-day streak!",
    );
  });
});

describe('ProfileManagementScreen', () => {
  it('sends a signed-out user to Auth', async () => {
    await mount(ProfileManagementScreen);
    expect(mockNavigate).toHaveBeenCalledWith('Auth');
    expect(getOpLog()).toEqual([]);
  });

  async function openDeleteModal() {
    setCurrentUser({uid: 'u1', email: 'Pat@Example.test'});
    const tree = await mount(ProfileManagementScreen);
    await press(tree, 'Delete My Account');
    await alertButton('Delete Account', 'Continue');
    const input = tree.root
      .findAllByType(TextInput)
      .find(i => i.props.placeholder === 'Enter your email to confirm')!;
    return {tree, input};
  }

  it('refuses a confirmation email that does not match', async () => {
    const {tree, input} = await openDeleteModal();
    await act(async () => input.props.onChangeText('someone@else.test'));
    await press(tree, 'Delete My Account');

    expect(Alert.alert).toHaveBeenCalledWith(
      'Email Mismatch',
      expect.any(String),
    );
    expect(getOpLog()).toEqual([]);
  });

  it('deletes with the typed email, then signs out on OK', async () => {
    seedCall('deleteUserAccount', {success: true});
    const signOut = jest.spyOn(instance, 'signOut');
    const {tree, input} = await openDeleteModal();
    await act(async () => input.props.onChangeText('pat@example.test'));
    await press(tree, 'Delete My Account');

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'deleteUserAccount',
        data: {confirmEmail: 'pat@example.test'},
      },
    ]);
    expect(signOut).not.toHaveBeenCalled();
    await alertButton('Account Deleted', 'OK');
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('exports the user data with {}', async () => {
    setCurrentUser({uid: 'u1', email: 'pat@example.test'});
    seedCall('exportUserData', {success: false});
    const tree = await mount(ProfileManagementScreen);

    await press(tree, 'Download My Data');
    await alertButton('Export Your Data', 'Export');

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'exportUserData', data: {}},
    ]);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Error',
      'Failed to export data. Please try again.',
    );
  });
});
