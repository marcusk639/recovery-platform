/**
 * Shared harness for the MemberDetailScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated. Member fixtures are obvious
 * fakes (no real names, numbers or dates belong in here).
 */
import React from 'react';
import {Alert, Linking, Platform} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export type MockState = {
  currentUser: {uid: string} | null;
  member: Record<string, unknown> | undefined;
  membersStatus: string;
  membersError: string | null;
  servicePositions: Record<string, unknown>[] | undefined;
  sponsorSettings: Record<string, unknown> | undefined;
  sponsorships: Record<string, unknown>[];
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: mockState.currentUser,
    }),
  ),
);
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMemberById: jest.fn(() => mockState.member),
  selectMembersStatus: () => mockState.membersStatus,
  selectMembersError: () => mockState.membersError,
  fetchGroupMembers: jest.fn((id: string) => ({type: 'members/fetch', id})),
}));
jest.mock('../store/slices/servicePositionsSlice', () => ({
  selectMemberServicePositionsForGroup: jest.fn(
    () => mockState.servicePositions,
  ),
  fetchServicePositionsForGroup: jest.fn((id: string) => ({
    type: 'positions/fetch',
    id,
  })),
}));
jest.mock('../store/slices/sponsorshipSlice', () => ({
  selectActiveSponsorship: () => undefined,
  selectAllSponsorships: () => mockState.sponsorships,
  selectSponsorSettings: jest.fn(() => mockState.sponsorSettings),
}));
jest.mock('../models/GroupModel', () => ({
  GroupModel: {
    isGroupAdmin: jest.fn(),
    makeAdmin: jest.fn(),
    removeAdmin: jest.fn(),
    removeMember: jest.fn(),
  },
}));
jest.mock('../models/DirectMessageModel', () => ({
  DirectMessageModel: {checkCanMessage: jest.fn()},
  generateThreadId: jest.fn((a: string, b: string) => `thread:${a}:${b}`),
}));
jest.mock('../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

// The report modal renders nothing but records its latest props, so suites
// can assert what the screen hands it and drive its callbacks.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/moderation/ReportContentModal',
  () => (props: Record<string, any>) => {
    mockChildProps.ReportContentModal = props;
    return null;
  },
);

import MemberDetailScreen from '../screens/homegroup/MemberDetailScreen';
export {GroupModel} from '../models/GroupModel';
export {
  DirectMessageModel,
  generateThreadId,
} from '../models/DirectMessageModel';
export {logger} from '../utils/logger';
export {
  selectMemberById,
  fetchGroupMembers,
} from '../store/slices/membersSlice';
export {
  selectMemberServicePositionsForGroup,
  fetchServicePositionsForGroup,
} from '../store/slices/servicePositionsSlice';
export {selectSponsorSettings} from '../store/slices/sponsorshipSlice';
import {GroupModel} from '../models/GroupModel';
import {DirectMessageModel} from '../models/DirectMessageModel';

export const mockNavigation = {navigate: jest.fn(), goBack: jest.fn()};
export const params = {groupId: 'g1', memberId: 'm-other'};

export const ok = {unwrap: () => Promise.resolve()};

export const JOINED = new Date(2020, 0, 15);

export const fakeMember = (fields: Record<string, unknown> = {}) => ({
  id: 'm-other',
  userId: 'uid-other',
  groupId: 'g1',
  name: 'test member',
  isAdmin: false,
  joinedAt: JOINED,
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.assign(mockState, {
    currentUser: {uid: 'uid-me'},
    member: fakeMember(),
    membersStatus: 'succeeded',
    membersError: null,
    servicePositions: [],
    sponsorSettings: undefined,
    sponsorships: [],
    ...overrides,
  });
}

/** The viewer is an admin of g1, looking at another member. */
export function asAdmin(overrides: Partial<MockState> = {}) {
  resetState(overrides);
  (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(true);
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

const element = (routeParams: Record<string, unknown>) => (
  <MemberDetailScreen
    route={{key: 'k', name: 'GroupMemberDetails', params: routeParams} as any}
    navigation={mockNavigation as any}
  />
);

export async function render(
  routeParams: Record<string, unknown> = params,
): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element(routeParams));
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(
  tree: renderer.ReactTestRenderer,
  routeParams: Record<string, unknown> = params,
) {
  await act(async () => {
    tree.update(element(routeParams));
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];

/** The nearest pressable ancestor (one with an onPress) of a node. */
export function pressableOf(node: ReactTestInstance): ReactTestInstance {
  let current: ReactTestInstance | null = node;
  while (current && typeof current.props.onPress !== 'function') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no pressable ancestor');
  }
  return current;
}

/** Presses like a finger would: a disabled pressable is an error, not a no-op. */
export async function press(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await pressable.props.onPress();
    await flush();
  });
}

export async function pressText(root: ReactTestInstance, text: string) {
  const node = textNode(root, text);
  if (!node) {
    throw new Error(`no text "${text}"`);
  }
  await press(node);
}

export const alertSpy = () => Alert.alert as jest.Mock;

/** Presses the named button of the most recent Alert.alert call. */
export async function pressAlertButton(text: string) {
  const calls = alertSpy().mock.calls;
  const buttons = calls[calls.length - 1][2] as {
    text: string;
    onPress?: () => unknown;
  }[];
  const button = buttons.find(b => b.text === text);
  await act(async () => {
    await button?.onPress?.();
    await flush();
  });
}

export function setPlatform(os: 'ios' | 'android') {
  Object.defineProperty(Platform, 'OS', {value: os, configurable: true});
}

export function setUp() {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    (GroupModel.isGroupAdmin as jest.Mock).mockResolvedValue(false);
    (GroupModel.makeAdmin as jest.Mock).mockResolvedValue(undefined);
    (GroupModel.removeAdmin as jest.Mock).mockResolvedValue(undefined);
    (GroupModel.removeMember as jest.Mock).mockResolvedValue(undefined);
    (DirectMessageModel.checkCanMessage as jest.Mock).mockResolvedValue({
      canMessage: true,
    });
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    resetState();
  });
  afterEach(() => {
    unmountAll();
    setPlatform(originalOS as 'ios' | 'android');
    jest.restoreAllMocks();
  });
}

export {act};
