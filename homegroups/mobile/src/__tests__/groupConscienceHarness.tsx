/**
 * Shared harness for the GroupConscienceScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (and groupConscienceQueries),
 * which guarantees the mocks are registered before the screen is evaluated.
 *
 * Fixtures are obviously fake: uids like 'user-1', proposal titles like
 * 'Fixture proposal A'. Nothing here logs a member name or a vote.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockSetOptions = jest.fn();
// One object for the whole suite, like the real navigation prop: the screen's
// header effect depends on its identity.
const mockNavigation = {
  navigate: (...args: unknown[]) => mockNavigate(...args),
  setOptions: (...args: unknown[]) => mockSetOptions(...args),
};
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

export type Vote = Record<string, unknown> & {id: string};
export type MockState = {
  currentUser: {uid: string} | null;
  group: Record<string, unknown> | undefined;
  votes: Vote[];
};
export const mockState = {} as MockState;

jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({currentUser: mockState.currentUser}),
}));

/** Every callable invocation, as (name, data). Resolves by default. */
export const mockCallable = jest.fn();
export const mockHttpsCallable = jest.fn();
export const mockFunctions = {instance: 'functions'};
jest.mock('@react-native-firebase/functions', () => ({
  getFunctions: () => mockFunctions,
  httpsCallable: (...args: unknown[]) => mockHttpsCallable(...args),
}));

export const mockFirestore = {instance: 'firestore'};
/** Called with the built query: {ref: {db, path}, constraints: [...]}. */
export const mockGetDocs = jest.fn();
jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => mockFirestore,
  collection: (db: unknown, path: string) => ({db, path}),
  where: (...args: unknown[]) => ['where', ...args],
  orderBy: (...args: unknown[]) => ['orderBy', ...args],
  query: (ref: unknown, ...constraints: unknown[]) => ({ref, constraints}),
  getDocs: (q: unknown) => mockGetDocs(q),
}));

export const mockStoreState = {store: 'root'};
export const mockSelectGroupById = jest.fn();
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector(mockStoreState),
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (...args: unknown[]) => mockSelectGroupById(...args),
}));

export const mockLoggerError = jest.fn();
jest.mock('../utils/logger', () => ({
  logger: {
    error: (...args: unknown[]) => mockLoggerError(...args),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import GroupConscienceScreen from '../screens/homegroup/GroupConscienceScreen';

/** The query snapshot getDocs resolves with for a list of votes. */
export const snapshotOf = (votes: Vote[]) => ({
  docs: votes.map(({id, ...data}) => ({id, data: () => data})),
});

/** A Firestore-Timestamp-like value for a fixed instant. */
export const ts = (iso: string) => ({toDate: () => new Date(iso)});

export const openVote = (fields: Record<string, unknown> = {}): Vote => ({
  id: 'v1',
  groupId: 'g1',
  groupName: 'Fixture Group',
  createdBy: 'user-admin',
  title: 'Fixture proposal A',
  options: ['Yes', 'No', 'Abstain'],
  votes: {},
  status: 'open',
  openedAt: ts('2026-03-01T02:30:00Z'),
  ...fields,
});

export const closedVote = (fields: Record<string, unknown> = {}): Vote => ({
  ...openVote({id: 'c1', title: 'Fixture proposal C'}),
  status: 'closed',
  closedAt: ts('2026-03-08T15:45:00Z'),
  result: {
    counts: {Yes: 2, No: 1},
    winner: 'Yes',
    quorumMet: true,
    totalVotes: 3,
    totalEligible: 5,
  },
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Fixture Group'});
  Object.assign(mockState, {
    currentUser: {uid: 'user-1'},
    group: {id: 'g1', name: 'Fixture Group', admins: ['user-admin']},
    votes: [],
    ...overrides,
  });
}

/** user-1 is an admin of g1. */
export const asAdmin = (overrides: Partial<MockState> = {}) =>
  resetState({
    group: {id: 'g1', name: 'Fixture Group', admins: ['user-1']},
    ...overrides,
  });

export function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupConscienceScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupConscienceScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const alertMock = () => Alert.alert as jest.Mock;
export const alertCalls = () => alertMock().mock.calls;
export const lastAlert = () => alertCalls()[alertCalls().length - 1];

/** Presses the button with this text in the most recent Alert. */
export async function pressAlertButton(text: string) {
  const buttons = lastAlert()[2] as {text: string; onPress?: () => unknown}[];
  const button = buttons.find(b => b.text === text)!;
  await act(async () => {
    await button.onPress?.();
    await flush();
  });
}

/** The callables invoked so far, as [name, data] pairs. */
export const calls = () => mockCallable.mock.calls;

/** Callable names httpsCallable was asked for, with the functions instance. */
export const callableLookups = () => mockHttpsCallable.mock.calls;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    mockGetDocs.mockImplementation(async () => snapshotOf(mockState.votes));
    mockCallable.mockResolvedValue({data: {}});
    mockHttpsCallable.mockImplementation(
      (_functions: unknown, name: string) => (data: unknown) =>
        mockCallable(name, data),
    );
    mockSelectGroupById.mockImplementation(() => mockState.group);
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
