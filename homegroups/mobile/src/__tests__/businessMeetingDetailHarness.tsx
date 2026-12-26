/**
 * Shared harness for the BusinessMeetingDetailScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert, Linking} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {logger} from '../utils/logger';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: mockGoBack}),
  useRoute: () => ({params: mockRouteParams}),
}));

export const mockAuth: {currentUser: {uid: string} | null} = {
  currentUser: {uid: 'user1'},
};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  ),
);

export const mockInsets = {top: 0, bottom: 0};
jest.mock('../hooks/useModalInsets', () => ({
  useModalInsets: () => mockInsets,
}));

export type MockState = {
  meeting: Record<string, unknown> | undefined;
  agenda: Record<string, unknown>[];
  status: string;
  group: Record<string, unknown> | undefined;
  members: {id: string; userId?: string; name?: string}[];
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

/** Every selector call, as [selector name, ...args after state]. */
export const mockSelectorCalls: unknown[][] = [];
const recorded =
  (name: string, value: () => unknown) =>
  (_state: object, ...args: unknown[]) => {
    mockSelectorCalls.push([name, ...args]);
    return value();
  };

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/businessMeetingsSlice', () => ({
  selectBusinessMeetingById: recorded('meeting', () => mockState.meeting),
  selectAgendaItems: recorded('agenda', () => mockState.agenda),
  selectBusinessMeetingsStatus: recorded('status', () => mockState.status),
  fetchBusinessMeetingById: jest.fn(() => ({type: 'bm/fetchById'})),
  updateMeetingStatus: jest.fn(() => ({type: 'bm/updateStatus'})),
  updateAttendees: jest.fn(() => ({type: 'bm/updateAttendees'})),
  updateMinutes: jest.fn(() => ({type: 'bm/updateMinutes'})),
  deleteBusinessMeeting: jest.fn(() => ({type: 'bm/delete'})),
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: recorded('group', () => mockState.group),
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: recorded('members', () => mockState.members),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import BusinessMeetingDetailScreen from '../screens/homegroup/BusinessMeetingDetailScreen';
export {
  deleteBusinessMeeting,
  fetchBusinessMeetingById,
  updateAttendees,
  updateMeetingStatus,
  updateMinutes,
} from '../store/slices/businessMeetingsSlice';

export const ADMIN_GROUP = {id: 'g1', name: 'Test Group', admins: ['user1']};
export const MEMBER_GROUP = {id: 'g1', name: 'Test Group', admins: ['other']};

export const MEMBERS = [
  {id: 'm1', userId: 'u-chair', name: 'Chair Person'},
  {id: 'm2', userId: 'u-sec', name: 'Secretary Person'},
  {id: 'm3', name: 'No Uid'},
];

export function meeting(fields: Record<string, unknown> = {}) {
  return {
    id: 'bm1',
    groupId: 'g1',
    date: new Date(2026, 2, 4, 12, 0),
    startTime: '19:05',
    endTime: '20:30',
    location: 'Church basement',
    isOnline: false,
    chair: 'u-chair',
    secretary: 'u-sec',
    attendees: ['u-chair'],
    agenda: [],
    decisions: [],
    status: 'scheduled',
    createdBy: 'user1',
    createdAt: new Date(2026, 0, 1),
    updatedAt: new Date(2026, 0, 1),
    ...fields,
  };
}

export function agendaItem(fields: Record<string, unknown> = {}) {
  return {
    id: 'a1',
    title: 'Treasurer report',
    presenter: 'u-sec',
    type: 'report',
    order: 0,
    status: 'pending',
    ...fields,
  };
}

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {
    groupId: 'g1',
    groupName: 'Test Group',
    meetingId: 'bm1',
  });
  Object.keys(mockResults).forEach(k => delete mockResults[k]);
  mockSelectorCalls.splice(0);
  Object.assign(mockInsets, {top: 0, bottom: 0});
  mockAuth.currentUser = {uid: 'user1'};
  mockDispatch.mockImplementation((action: {type: string}) =>
    (mockResults[action.type] ?? ok)(),
  );
  Object.assign(mockState, {
    meeting: meeting(),
    agenda: [],
    status: 'succeeded',
    group: ADMIN_GROUP,
    members: MEMBERS,
    ...overrides,
  });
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
    tree = renderer.create(<BusinessMeetingDetailScreen />);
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
    tree.update(<BusinessMeetingDetailScreen />);
    await new Promise(resolve => setImmediate(resolve));
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export type LogSpies = Record<'error' | 'warn' | 'debug', jest.Mock>;
export let logs = {} as LogSpies;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    logs = {
      error: jest.spyOn(logger, 'error').mockImplementation(() => {}),
      warn: jest.spyOn(logger, 'warn').mockImplementation(() => {}),
      debug: jest.spyOn(logger, 'debug').mockImplementation(() => {}),
    } as unknown as LogSpies;
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
export * from './businessMeetingDetailQueries';
