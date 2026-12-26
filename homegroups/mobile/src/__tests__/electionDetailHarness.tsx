/**
 * Shared harness for the ElectionDetailScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (and electionDetailQueries),
 * which guarantees the mocks are registered before the screen is evaluated.
 *
 * Firebase runs on the operation-log mocks (__mocks__/firebase-modular): the
 * election is seeded with seedDoc and every read, callable and batch write is
 * asserted through getOpLog(). All names below are obviously fake fixtures.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

export const mockSetOptions = jest.fn();
export const mockNavigate = jest.fn();
// Stable across renders, like a real navigation object.
const mockNavigation = {navigate: mockNavigate, setOptions: mockSetOptions};
export const mockRouteParams = {
  groupId: 'g1',
  groupName: 'Test Group',
  electionId: 'e1',
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

/**
 * getDoc waits on mockGate.wait() before reading, so a suite can hold the
 * load open and observe the loading / refreshing state.
 */
export const mockGate: {wait: () => Promise<void>} = {
  wait: () => Promise.resolve(),
};
jest.mock('@react-native-firebase/firestore', () => {
  const real = require('../../__mocks__/firebase-modular/firestore');
  return {
    ...real,
    getDoc: async (ref: unknown) => {
      await mockGate.wait();
      return real.getDoc(ref);
    },
  };
});
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/functions'),
);

export const mockState: {group: Record<string, unknown> | undefined} = {
  group: undefined,
};
export const mockSelectorArgs: unknown[][] = [];
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (...args: unknown[]) => {
    mockSelectorArgs.push(args);
    return mockState.group;
  },
}));
jest.mock('../utils/logger', () => ({
  logger: {error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn()},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  readDoc,
  resetOpLog,
  seedDoc,
} from '../../__mocks__/firebase-modular/log';
import {logger} from '../utils/logger';
import ElectionDetailScreen from '../screens/homegroup/ElectionDetailScreen';

export {failNext, getOpLog, readDoc, seedDoc, setCurrentUser, logger};

export const READ = {op: 'get', path: 'group_elections/e1'};
export const SERVER_TS = {__fv: 'serverTimestamp'};

/** Fake nominees: "Nominee A/B/C" with user ids n-a, n-b, n-c. */
export const nominee = (id: string, fields: Record<string, unknown> = {}) => ({
  userId: id,
  displayName: `Nominee ${id.slice(2).toUpperCase()}`,
  nominatedBy: id,
  ...fields,
});

export const baseElection = (fields: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  positionId: 'pos-1',
  positionName: 'GSR',
  status: 'nominations_open',
  nominees: [nominee('n-a'), nominee('n-b')],
  votes: {},
  ...fields,
});

/** Signed in as `uid` (null = signed out); admin when `admin` is true. */
export function resetHarness(
  opts: {uid?: string | null; admin?: boolean; group?: unknown} = {},
) {
  resetOpLog();
  mockSetOptions.mockReset();
  mockNavigate.mockReset();
  mockSelectorArgs.length = 0;
  mockGate.wait = () => Promise.resolve();
  Object.assign(mockRouteParams, {
    groupId: 'g1',
    groupName: 'Test Group',
    electionId: 'e1',
  });
  const uid = opts.uid === undefined ? 'me' : opts.uid;
  setCurrentUser(uid === null ? null : {uid});
  mockState.group =
    'group' in opts
      ? (opts.group as Record<string, unknown> | undefined)
      : {id: 'g1', admins: opts.admin ? [uid, 'other'] : ['other']};
  (logger.error as jest.Mock).mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
}

export const flush = () => new Promise(resolve => setImmediate(resolve));

/** Seeds group_elections/e1 (unless `election` is null) and renders. */
export async function renderScreen(
  election: Record<string, unknown> | null = baseElection(),
) {
  if (election) {
    seedDoc('group_elections/e1', election);
  }
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<ElectionDetailScreen />);
    await flush();
  });
  return tree!;
}

/** A load gate: getDoc blocks until release() is called. */
export function holdLoads() {
  let release: () => void = () => {};
  mockGate.wait = () =>
    new Promise<void>(resolve => {
      release = resolve;
    });
  return {
    release: async () => {
      await act(async () => {
        release();
        await flush();
      });
    },
  };
}

/** Every Alert.alert call as [title, message, buttons]. */
export const alerts = () => (Alert.alert as jest.Mock).mock.calls;

/** Presses the named button of the most recent Alert. */
export async function pressAlertButton(text: string) {
  const calls = alerts();
  const buttons = calls[calls.length - 1][2] as {
    text: string;
    onPress?: () => unknown;
  }[];
  const button = buttons.find(b => b.text === text);
  if (!button) {
    throw new Error(`No alert button "${text}"`);
  }
  await act(async () => {
    await button.onPress?.();
    await flush();
  });
}

/** The options last handed to navigation.setOptions. */
export const lastOptions = () => {
  const calls = mockSetOptions.mock.calls;
  return calls[calls.length - 1]?.[0];
};
