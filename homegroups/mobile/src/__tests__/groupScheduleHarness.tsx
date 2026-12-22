/**
 * Shared harness for the GroupScheduleScreen characterization suites. The
 * jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed; test files import ONLY from this module, so the mocks are
 * registered before the screen is evaluated.
 */
import React from 'react';
import {Alert, Linking, Share} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockSetOptions = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
// One stable object, as React Navigation gives, so effect deps stay testable.
const mockNavigation = {navigate: mockNavigate, setOptions: mockSetOptions};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockState = {
  currentUser: {uid: string} | null;
  group: Record<string, unknown> | undefined;
  meetings: Record<string, unknown>[];
  meetingsStatus: string;
  groupsStatus: string;
  instanceIds: string[] | undefined;
  instanceEntities: Record<string, Record<string, unknown> | undefined>;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();
export const mockCallable = jest.fn();
export const mockHttpsCallable = jest.fn((_name: string) => mockCallable);

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: mockState.currentUser,
    }),
  ),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: mockHttpsCallable,
    }),
  ),
);
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
// Function declarations (hoisted for the mock factories). Group-scoped
// selectors answer only for the route's group, so a wrong id shows up.
function mockForRouteGroup<T>(id: unknown, value: T, fallback: T): T {
  return id === mockRouteParams.groupId ? value : fallback;
}
function mockThunk(type: string, key: string) {
  return jest.fn((value: unknown) => ({type, [key]: value}));
}
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (_s: object, id: string) =>
    mockForRouteGroup(id, mockState.group, undefined),
  selectGroupsStatus: () => mockState.groupsStatus,
  fetchGroupById: jest.fn((id: string) => ({type: 'groups/fetchById', id})),
}));
jest.mock('../store/slices/meetingsSlice', () => ({
  selectGroupMeetings: (_s: object, id: string) =>
    mockForRouteGroup(id, mockState.meetings, []),
  selectMeetingsStatus: () => mockState.meetingsStatus,
  selectMeetingById: () => undefined,
  selectGroupMeetingInstanceIds: (_s: object, id: string) =>
    mockForRouteGroup(id, mockState.instanceIds, undefined),
  selectAllMeetingInstances: () => mockState.instanceEntities,
  fetchGroupMeetings: mockThunk('meetings/fetchGroupMeetings', 'arg'),
  fetchUpcomingMeetingInstances: mockThunk(
    'meetings/fetchUpcomingInstances',
    'id',
  ),
  createMeeting: mockThunk('meetings/createMeeting', 'arg'),
  updateMeeting: mockThunk('meetings/updateMeeting', 'arg'),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

// The form modal renders nothing but records its latest props, so suites can
// assert what the screen hands it and drive its callbacks.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/meetings/MeetingModal',
  () => (props: Record<string, any>) => {
    mockChildProps.MeetingModal = props;
    return null;
  },
);

import GroupScheduleScreen from '../screens/homegroup/GroupScheduleScreen';

export const ok = {unwrap: () => Promise.resolve()};
export const fail = (error: unknown) => ({
  unwrap: () => Promise.reject(error),
});

export const meeting = (fields: Record<string, unknown> = {}) => ({
  id: 'm1',
  name: 'Tuesday Night Group',
  type: 'Open',
  day: 'tuesday',
  time: '19:30',
  ...fields,
});

/** 15 Jan 2026, 19:30 local time. */
export const SCHEDULED = new Date(2026, 0, 15, 19, 30);

export const instance = (fields: Record<string, unknown> = {}) => ({
  instanceId: 'i1',
  meetingId: 'm1',
  groupId: 'g1',
  name: 'Tuesday Night Group',
  type: 'Open',
  day: 'tuesday',
  time: '19:30',
  scheduledAt: SCHEDULED,
  isCancelled: false,
  templateUpdatedAt: new Date(2026, 0, 1),
  ...fields,
});

/** Puts instances in the store, listed for the group in the given order. */
export function withInstances(list: Record<string, unknown>[]) {
  mockState.instanceIds = list.map(i => i.instanceId as string);
  mockState.instanceEntities = Object.fromEntries(
    list.map(i => [i.instanceId as string, i]),
  );
}

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.assign(mockState, {
    currentUser: {uid: 'user1'},
    group: {id: 'g1', name: 'Test Group', admins: ['other']},
    meetings: [],
    meetingsStatus: 'succeeded',
    groupsStatus: 'succeeded',
    instanceIds: [],
    instanceEntities: {},
    ...overrides,
  });
}

/** user1 is an admin of g1. */
export const asAdmin = (overrides: Partial<MockState> = {}) =>
  resetState({
    group: {id: 'g1', name: 'Test Group', admins: ['user1']},
    ...overrides,
  });

// A suite's first full render can pass Jest's 5s default on a loaded CI runner.
jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupScheduleScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupScheduleScreen />);
    await flush();
  });
}

/** Renders the header buttons the screen last handed to setOptions. */
export function renderHeader(): ReactTestInstance {
  const options = mockSetOptions.mock.calls.at(-1)?.[0];
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(options.headerRight());
  });
  mounted.push(tree);
  return tree.root;
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const testIDs = (root: ReactTestInstance) =>
  root
    .findAll(n => typeof n.type === 'string' && Boolean(n.props.testID))
    .map(n => n.props.testID as string);

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) => {
  const [node] = root.findAll(n => n.type === 'Text' && textOf(n) === text);
  if (!node) {
    throw new Error(`no Text "${text}"`);
  }
  return node;
};

export const icons = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon').map(n => n.props.name as string);

/** Raw strings or numbers rendered directly under a host View. */
export const strayChildren = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'View')
    .flatMap(n =>
      ([] as unknown[])
        .concat(n.props.children)
        .filter(c => typeof c === 'string' || typeof c === 'number'),
    );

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

export const pressEvent = () => ({stopPropagation: jest.fn()});

/** Presses like a finger would: a disabled pressable is an error, not a no-op. */
export async function press(node: ReactTestInstance, event = pressEvent()) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await pressable.props.onPress(event);
    await flush();
  });
  return event;
}

export async function pressID(
  root: ReactTestInstance,
  id: string,
  event = pressEvent(),
) {
  const [node] = root.findAll(n => n.props.testID === id);
  if (!node) {
    throw new Error(`no testID "${id}"`);
  }
  return press(node, event);
}

/** The first pressable whose accessibilityLabel matches, within root. */
export function byLabel(root: ReactTestInstance, label: string) {
  return root.findAll(
    n =>
      n.props.accessibilityLabel === label &&
      typeof n.props.onPress === 'function',
    {deep: false},
  );
}

export function dispatched() {
  return mockDispatch.mock.calls.map(c => c[0]);
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    mockCallable.mockResolvedValue({
      data: {csv: '', json: '', instructions: ''},
    });
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Share, 'share').mockResolvedValue({action: 'sharedAction'});
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act, Alert, Linking, Share};
