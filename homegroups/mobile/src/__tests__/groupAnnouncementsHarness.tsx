/**
 * Shared harness for the GroupAnnouncementsScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert, Text, TextInput} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams}),
}));

export const mockTrial = {
  isInTrial: false,
  isActive: true,
  isExpired: false,
  daysRemaining: 0,
  trialEndDate: null,
};
jest.mock('../hooks/useTrialStatus', () => ({
  useTrialStatus: () => mockTrial,
}));

export const mockAuth: {currentUser: {uid: string} | null} = {
  currentUser: {uid: 'user1'},
};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  ),
);

export const mockCallable = jest.fn();
export const mockHttpsCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => mockHttpsCallable(name),
    }),
  ),
);
jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    () => ({}),
  ),
);

export type MockState = {
  group: Record<string, unknown> | undefined;
  adminGroups: (Record<string, unknown> | undefined)[];
  members: {userId: string; name?: string}[];
  announcements: Record<string, unknown>[];
  status: string;
  error: string | null;
};
export const mockState = {} as MockState;

// Each thunk returns a plain action; the result of dispatching it is looked up
// by action type, so a suite can make one call fail or hang.
type Unwrappable = {unwrap: () => Promise<unknown>};
export const mockResults: Record<string, () => Unwrappable> = {};
export const ok = (): Unwrappable => ({unwrap: () => Promise.resolve()});
export const fails = (error: unknown) => (): Unwrappable => ({
  unwrap: () => Promise.reject(error),
});
export const hangs = (): Unwrappable => ({unwrap: () => new Promise(() => {})});
export const mockDispatch = jest.fn();

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: () => mockState.group,
  selectAdminGroups: () => mockState.adminGroups,
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => mockState.members,
}));
jest.mock('../store/slices/announcementsSlice', () => ({
  selectAnnouncementsByGroupId: () => mockState.announcements,
  selectAnnouncementsStatus: () => mockState.status,
  selectAnnouncementsError: () => mockState.error,
  fetchAnnouncementsForGroup: jest.fn(() => ({type: 'announcements/fetch'})),
  createAnnouncement: jest.fn(() => ({type: 'announcements/create'})),
  deleteAnnouncement: jest.fn(() => ({type: 'announcements/delete'})),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

// Children with deep dependency trees render nothing (or their children) but
// record their latest props, so suites can assert on what the screen passes.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/subscription/FeatureTooltip',
  () => (props: Record<string, any>) => {
    mockChildProps.FeatureTooltip = props;
    return props.children;
  },
);
jest.mock(
  '../components/payments/AskAdminUpgradeModal',
  () => (props: Record<string, any>) => {
    mockChildProps.AskAdminUpgradeModal = props;
    return null;
  },
);

import GroupAnnouncementsScreen from '../screens/homegroup/GroupAnnouncementsScreen';
export {
  createAnnouncement,
  deleteAnnouncement,
  fetchAnnouncementsForGroup,
} from '../store/slices/announcementsSlice';

export const ADMIN_GROUP = {
  id: 'g1',
  name: 'Test Group',
  admins: ['user1'],
};
export const MEMBER_GROUP = {id: 'g1', name: 'Test Group', admins: ['other']};

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.keys(mockResults).forEach(k => delete mockResults[k]);
  Object.assign(mockTrial, {
    isInTrial: false,
    isActive: true,
    isExpired: false,
  });
  mockAuth.currentUser = {uid: 'user1'};
  mockHttpsCallable.mockReturnValue(mockCallable);
  mockCallable.mockResolvedValue({data: {createdCount: 2}});
  mockDispatch.mockImplementation((action: {type: string}) =>
    (mockResults[action.type] ?? ok)(),
  );
  Object.assign(mockState, {
    group: ADMIN_GROUP,
    adminGroups: [ADMIN_GROUP],
    members: [],
    announcements: [],
    status: 'succeeded',
    error: null,
    ...overrides,
  });
}

export function announcement(fields: Record<string, unknown> = {}) {
  return {
    id: 'a1',
    title: 'Business meeting',
    content: 'We meet after the regular meeting.',
    isPinned: false,
    createdAt: new Date(2026, 0, 15, 10, 30),
    updatedAt: new Date(2026, 0, 15, 10, 30),
    createdBy: 'other',
    authorName: 'Sam',
    groupId: 'g1',
    userId: 'other',
    memberId: 'other',
    status: 'published',
    ...fields,
  };
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

export const flush = () =>
  act(async () => {
    await new Promise(resolve => setImmediate(resolve));
  });

const mounted: renderer.ReactTestRenderer[] = [];

export async function renderTree(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupAnnouncementsScreen />);
    await new Promise(resolve => setImmediate(resolve));
  });
  mounted.push(tree);
  return tree;
}

export async function render(): Promise<ReactTestInstance> {
  return (await renderTree()).root;
}

/** Re-render the mounted screen after changing mockState. */
export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupAnnouncementsScreen />);
    await new Promise(resolve => setImmediate(resolve));
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type !== 'string');

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === Text).map(textOf);

/** The nearest pressable ancestor of the Text that reads exactly `text`. */
export function pressableWithText(root: ReactTestInstance, text: string) {
  const label = root.find(n => n.type === Text && textOf(n) === text);
  let node: ReactTestInstance | null = label;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${text}"`);
  }
  return node;
}

export async function press(node: ReactTestInstance) {
  await act(async () => {
    node.props.onPress();
    await new Promise(resolve => setImmediate(resolve));
  });
}

export const pressID = (root: ReactTestInstance, id: string) =>
  press(byTestID(root, id)[0]);

export const pressText = (root: ReactTestInstance, text: string) =>
  press(pressableWithText(root, text));

export function type(input: ReactTestInstance, value: string) {
  act(() => input.props.onChangeText(value));
}

export const inputWithPlaceholder = (root: ReactTestInstance, p: string) =>
  root.find(n => n.type === TextInput && n.props.placeholder === p);

export const alertMock = () => Alert.alert as jest.Mock;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
