/**
 * Shared harness for the GroupMilestonesScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * Milestones come from sobriety dates, which are health data: every fixture
 * here is an obviously fake member ("Test Member A") and nothing is printed.
 */
import React from 'react';
import {Alert, Share} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {flush} from './groupMilestonesQueries';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockUser = {
  uid: string;
  getIdTokenResult: jest.Mock;
};
export const mockAuth: {currentUser: MockUser | null} = {currentUser: null};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      get currentUser() {
        return mockAuth.currentUser;
      },
    }),
  ),
);

/** Every callable invocation, as (name, data). */
export const mockCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => (data: unknown) =>
        mockCallable(name, data),
    }),
  ),
);
jest.mock('react-native-html-to-pdf', () => ({generatePDF: jest.fn()}));
jest.mock('../components/milestones/AnniversaryCard', () => ({
  generateAnniversaryCardHTML: jest.fn(() => '<html>card</html>'),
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

import GroupMilestonesScreen from '../screens/homegroup/GroupMilestonesScreen';
export {generatePDF} from 'react-native-html-to-pdf';
export {generateAnniversaryCardHTML} from '../components/milestones/AnniversaryCard';
export {logger} from '../utils/logger';
import {generatePDF} from 'react-native-html-to-pdf';

export const GROUP_NAME = 'Test Group #1';

export type Doc = {
  memberId: string;
  userId: string;
  displayName: string;
  sobrietyDate: string;
  milestones: unknown[];
  nextMilestoneDate?: string;
  nextMilestoneDays?: number;
};

/** An obviously fake member; the sobriety date is a placeholder. */
export const doc = (fields: Partial<Doc> = {}): Doc => ({
  memberId: 'g1_uA',
  userId: 'uA',
  displayName: 'Test Member A',
  sobrietyDate: '2000-01-01T00:00:00.000Z',
  milestones: [],
  nextMilestoneDays: 365,
  ...fields,
});

export const recent = (fields: Record<string, unknown> = {}) => ({
  memberId: 'g1_uA',
  displayName: 'Test Member A',
  days: 30,
  chipGivenAt: '2026-01-15T12:00:00.000Z',
  chipGivenBy: 'admin1',
  ...fields,
});

export type Milestones = {
  all: Doc[];
  upcoming: Doc[];
  recent: ReturnType<typeof recent>[];
};

type Responder = (data: unknown) => Promise<unknown>;
export const responders: Record<string, Responder> = {};

export function respond(name: string, responder: Responder) {
  responders[name] = responder;
}

export function seedMilestones(data: Partial<Milestones>) {
  respond('getMilestones', () =>
    Promise.resolve({data: {all: [], upcoming: [], recent: [], ...data}}),
  );
}

export const callsTo = (name: string) =>
  mockCallable.mock.calls.filter(c => c[0] === name).map(c => c[1]);

export function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

/** Signs in a user whose token lists the given admin groups. */
export function signIn(adminGroups: string[] | undefined, uid = 'admin1') {
  mockAuth.currentUser = {
    uid,
    getIdTokenResult: jest.fn(() =>
      Promise.resolve({claims: adminGroups ? {adminGroups} : {}}),
    ),
  };
  return mockAuth.currentUser;
}

export const asAdmin = () => signIn(['g1']);
export const asMember = () => signIn([]);

export function resetState() {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: GROUP_NAME});
  Object.keys(responders).forEach(k => delete responders[k]);
  seedMilestones({});
  respond('recordMilestone', () => Promise.resolve({data: {success: true}}));
  mockCallable.mockImplementation((name: string, data: unknown) =>
    responders[name]
      ? responders[name](data)
      : Promise.reject(new Error(`no responder for ${name}`)),
  );
  asMember();
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupMilestonesScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

/** Mounts without waiting for the load to settle. */
export function renderPending(): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<GroupMilestonesScreen />);
  });
  mounted.push(tree);
  return tree;
}

export async function rerender() {
  const tree = mounted[mounted.length - 1];
  await act(async () => {
    tree.update(<GroupMilestonesScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Share, 'share').mockResolvedValue({action: 'sharedAction'});
    (generatePDF as jest.Mock).mockResolvedValue({
      filePath: '/docs/card.pdf',
    });
  });
  afterEach(() => {
    unmountAll();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
export * from './groupMilestonesQueries';
