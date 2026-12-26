/**
 * Shared harness for the MySponsorshipsScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * Firestore is a small fake: query()/where() build plain descriptors and
 * getDocs() answers from mockState by which of the screen's four queries it
 * is, so suites can assert the exact query arguments. Every fixture is
 * obviously fake (Sponsee One, Sponsor Two, ...).
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockParentNavigate = jest.fn();
export const mockNav: {parent: {navigate: jest.Mock} | undefined} = {
  parent: {navigate: mockParentNavigate},
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), getParent: () => mockNav.parent}),
}));

export type FakeDoc = {
  id: string;
  data: () => Record<string, unknown>;
  ref: {path: string};
};
export type MockState = {
  currentUser: {uid: string} | null;
  userData: Record<string, unknown> | null;
  asSponsor: FakeDoc[];
  asSponsee: FakeDoc[];
  requestsToMe: FakeDoc[];
  requestsFromMe: FakeDoc[];
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

type Where = {field: string; op: string; value: unknown};
type Query = {source: {kind: string; name: string}; wheres: Where[]};

/** Which mockState list a query reads, by source kind and first field. */
export function listFor(q: Query): keyof MockState {
  const grouped = q.source.kind === 'collectionGroup';
  const bySponsor = q.wheres[0]?.field === 'sponsorId';
  if (grouped) {
    return bySponsor ? 'requestsToMe' : 'requestsFromMe';
  }
  return bySponsor ? 'asSponsor' : 'asSponsee';
}

export const mockGetDocs = jest.fn();
export const defaultGetDocs = (q: Query) =>
  Promise.resolve({docs: mockState[listFor(q)] as FakeDoc[]});

jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: () => ({}),
  collection: (_db: unknown, name: string) => ({kind: 'collection', name}),
  collectionGroup: (_db: unknown, name: string) => ({
    kind: 'collectionGroup',
    name,
  }),
  where: (field: string, op: string, value: unknown) => ({field, op, value}),
  query: (source: unknown, ...wheres: unknown[]) => ({source, wheres}),
  getDocs: (q: unknown) => mockGetDocs(q),
}));
jest.mock('@react-native-firebase/auth', () => ({
  getAuth: () => ({currentUser: mockState.currentUser}),
}));
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/authSlice', () => ({
  selectUserData: () => mockState.userData,
}));
jest.mock('../store/slices/sponsorshipSlice', () => ({
  selectAllSponsorships: () => [],
  updateSponsorshipStatus: jest.fn((arg: unknown) => ({
    type: 'sponsorship/updateStatus',
    arg,
  })),
  acceptSponsorshipRequest: jest.fn((arg: unknown) => ({
    type: 'sponsorship/accept',
    arg,
  })),
  rejectSponsorshipRequest: jest.fn((arg: unknown) => ({
    type: 'sponsorship/reject',
    arg,
  })),
}));
jest.mock('../utils/logger', () => ({
  logger: {error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn()},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);
jest.mock('../components/UserImage', () => 'UserImage');

import MySponsorshipsScreen from '../screens/sponsorship/MySponsorshipsScreen';
export {
  updateSponsorshipStatus,
  acceptSponsorshipRequest,
  rejectSponsorshipRequest,
} from '../store/slices/sponsorshipSlice';
export {logger} from '../utils/logger';

export const ME = 'user-me';

/** A sponsorships/{id} doc. `startDate` is a Date or undefined. */
export const sponsorshipDoc = (
  id: string,
  fields: Record<string, unknown> & {startDate?: Date},
): FakeDoc => {
  const {startDate, ...rest} = fields;
  return {
    id,
    data: () => ({
      ...rest,
      ...(startDate ? {startDate: {toDate: () => startDate}} : {}),
    }),
    ref: {path: `sponsorships/${id}`},
  };
};

/** A groups/{groupId}/sponsorshipRequests/{id} doc. */
export const requestDoc = (
  id: string,
  groupId: string,
  fields: Record<string, unknown> & {createdAt?: Date},
  path = `groups/${groupId}/sponsorshipRequests/${id}`,
): FakeDoc => {
  const {createdAt, ...rest} = fields;
  return {
    id,
    data: () => ({
      status: 'pending',
      ...rest,
      ...(createdAt ? {createdAt: {toDate: () => createdAt}} : {}),
    }),
    ref: {path},
  };
};

export function resetState(overrides: Partial<MockState> = {}) {
  mockNav.parent = {navigate: mockParentNavigate};
  Object.assign(mockState, {
    currentUser: {uid: ME},
    userData: {sponsorSettings: {isAvailable: false}},
    asSponsor: [],
    asSponsee: [],
    requestsToMe: [],
    requestsFromMe: [],
    ...overrides,
  });
}

/** A promise the suite settles by hand, to observe in-flight states. */
export function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

/** Makes the next dispatch's unwrap() settle with the given promise. */
export const unwrapWith = (p: Promise<unknown>) =>
  mockDispatch.mockReturnValueOnce({unwrap: () => p});

/** Makes the next dispatch's unwrap() reject with `err` when called. */
export const unwrapRejects = (err: unknown) =>
  mockDispatch.mockReturnValueOnce({unwrap: () => Promise.reject(err)});

jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MySponsorshipsScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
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

export const textNodes = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text);

export const iconNames = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon').map(n => n.props.name);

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

/** Presses the index-th Text node reading exactly `text`. */
export const pressText = (root: ReactTestInstance, text: string, index = 0) =>
  press(textNodes(root, text)[index]);

export const alertSpy = () => Alert.alert as unknown as jest.Mock;

/** The latest Alert.alert call as [title, message, buttons]. */
export function lastAlert(): [string, string, any[] | undefined] {
  const calls = alertSpy().mock.calls;
  return calls[calls.length - 1] as [string, string, any[] | undefined];
}

/** Presses a button of the latest alert by its text. */
export async function pressAlertButton(text: string) {
  const button = (lastAlert()[2] ?? []).find(b => b.text === text);
  if (!button) {
    throw new Error(`no alert button ${text}`);
  }
  // Not awaited: a handler may wait on a deferred the suite settles later.
  await act(async () => {
    button.onPress?.();
    await flush();
    await flush();
  });
}

/** Pulls to refresh via the ScrollView's RefreshControl. */
export async function pullToRefresh(root: ReactTestInstance) {
  const list = root.findAll(
    n => n.props.testID === 'my-sponsorships-list' && n.props.refreshControl,
  )[0];
  await act(async () => {
    list.props.refreshControl.props.onRefresh();
    await flush();
  });
}

export function refreshingProp(root: ReactTestInstance): boolean {
  const list = root.findAll(
    n => n.props.testID === 'my-sponsorships-list' && n.props.refreshControl,
  )[0];
  return list.props.refreshControl.props.refreshing;
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockGetDocs.mockImplementation(defaultGetDocs);
    mockDispatch.mockReturnValue({unwrap: () => Promise.resolve()});
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
