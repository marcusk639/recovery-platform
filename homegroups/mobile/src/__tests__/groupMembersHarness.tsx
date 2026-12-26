/**
 * Shared harness for the GroupMembersScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (and the queries module),
 * which guarantees the mocks are registered before the screen is evaluated.
 *
 * The screen shows member names, roles and sobriety dates: every fixture here
 * is an obviously fake member ("Member Alpha") and nothing is printed.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {flush} from './groupMembersQueries';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockMember = {
  id: string;
  groupId: string;
  userId: string;
  name: string;
  isAdmin?: boolean;
  position?: string;
  photoUrl?: string;
  sobrietyDate?: string;
  showSobrietyDate?: unknown;
};
export type MockPosition = {
  id: string;
  groupId: string;
  name: string;
  currentHolderId?: string | null;
};
export type MockState = {
  currentUser: {uid: string} | null;
  group: Record<string, unknown> | undefined;
  members: MockMember[];
  positions: MockPosition[];
  membersStatus: string;
  groupsStatus: string;
  membersError: string | null;
  insetsBottom: number;
};
export const mockState = {} as MockState;

/**
 * What each dispatched thunk's unwrap() returns, keyed by action type. A type
 * with no entry resolves at once.
 */
export const mockUnwrap: Record<string, () => Promise<unknown>> = {};
export const mockDispatch = jest.fn((action: {type: string}) => ({
  ...action,
  unwrap: () => (mockUnwrap[action.type] ?? (() => Promise.resolve()))(),
}));

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      get currentUser() {
        return mockState.currentUser;
      },
    }),
  ),
);
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: jest.fn(() => mockState.members),
  selectGroupAdmins: jest.fn(() => []),
  selectMembersStatus: () => mockState.membersStatus,
  selectMembersError: () => mockState.membersError,
  fetchGroupMembers: jest.fn((id: string) => ({type: 'members/fetch', id})),
  toggleAdmin: jest.fn((arg: unknown) => ({type: 'members/toggleAdmin', arg})),
  removeMember: jest.fn((arg: unknown) => ({type: 'members/remove', arg})),
}));
jest.mock('../store/slices/adminRemovalSlice', () => ({
  initiateAdminRemoval: jest.fn((arg: unknown) => ({
    type: 'adminRemoval/initiate',
    arg,
  })),
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: jest.fn(() => mockState.group),
  selectGroupsStatus: () => mockState.groupsStatus,
}));
jest.mock('../store/slices/servicePositionsSlice', () => ({
  selectServicePositionsForGroup: jest.fn(() => mockState.positions),
  fetchServicePositionsForGroup: jest.fn((id: string) => ({
    type: 'positions/fetch',
    id,
  })),
}));
jest.mock('../hooks/useModalInsets', () => ({
  useModalInsets: () => ({top: 0, bottom: mockState.insetsBottom}),
}));
jest.mock('../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
    log: jest.fn(),
  },
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

// The invite modal renders nothing but records its latest props, so suites
// can assert what the screen hands it and drive its onClose.
export const mockInviteProps: {current: Record<string, any> | null} = {
  current: null,
};
jest.mock(
  '../components/groups/GroupInviteModal',
  () => (props: Record<string, any>) => {
    mockInviteProps.current = props;
    return null;
  },
);

import GroupMembersScreen from '../screens/homegroup/GroupMembersScreen';
export {
  fetchGroupMembers,
  removeMember,
  selectMembersByGroupId,
  toggleAdmin,
} from '../store/slices/membersSlice';
export {initiateAdminRemoval} from '../store/slices/adminRemovalSlice';
export {selectGroupById} from '../store/slices/groupsSlice';
export {
  fetchServicePositionsForGroup,
  selectServicePositionsForGroup,
} from '../store/slices/servicePositionsSlice';
export {logger} from '../utils/logger';

/** A member of g1; `key` makes the ids (`g1_u-<key>`, `u-<key>`). */
export const member = (
  key: string,
  fields: Partial<MockMember> = {},
): MockMember => ({
  id: `g1_u-${key}`,
  groupId: 'g1',
  userId: `u-${key}`,
  name: `Member ${key}`,
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1'});
  Object.keys(mockUnwrap).forEach(k => delete mockUnwrap[k]);
  mockInviteProps.current = null;
  Object.assign(mockState, {
    currentUser: {uid: 'u-me'},
    group: {id: 'g1', name: 'Test Group', admins: ['u-other']},
    members: [],
    positions: [],
    membersStatus: 'succeeded',
    groupsStatus: 'succeeded',
    membersError: null,
    insetsBottom: 0,
    ...overrides,
  });
}

/** u-me is an admin of g1. */
export const asAdmin = (overrides: Partial<MockState> = {}) =>
  resetState({
    group: {id: 'g1', name: 'Test Group', admins: ['u-other', 'u-me']},
    ...overrides,
  });

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupMembersScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupMembersScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export function dispatchedTypes() {
  return mockDispatch.mock.calls.map(c => c[0]?.type);
}

export let alertSpy: jest.SpyInstance;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

/** Presses the button labelled `text` in the latest Alert.alert call. */
export async function pressAlertButton(text: string) {
  const buttons = alertSpy.mock.calls.at(-1)?.[2] as
    | {text: string; onPress?: () => unknown}[]
    | undefined;
  const button = buttons?.find(b => b.text === text);
  if (!button) {
    throw new Error(`no alert button ${text}`);
  }
  await act(async () => {
    await button.onPress?.();
    await flush();
  });
}

export {act};
