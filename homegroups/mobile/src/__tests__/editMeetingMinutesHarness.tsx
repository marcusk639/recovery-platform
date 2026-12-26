/**
 * Shared harness for the EditMeetingMinutesScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (and the queries module),
 * which guarantees the mocks are registered before the screen is evaluated.
 *
 * Minutes hold attendee names, group business and treasury amounts: every
 * fixture is obviously fake ("Test Chair A") and nothing is printed.
 *
 * Firestore, Auth and Functions use the operation-log mocks in
 * __mocks__/firebase-modular, so a suite asserts the exact reads and the
 * exact saveMeetingMinutes payload. Callables can be held open with
 * holdCalls() to observe the saving state.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockSetOptions = jest.fn();
export const mockAddListener = jest.fn(() => jest.fn());
export const mockRouteParams: Record<string, unknown> = {};
// One stable object, as React Navigation hands out: the screen's header
// effect lists `navigation` as a dependency, so a fresh object per render
// would re-run it and hide the stale-closure behaviour the header suite pins.
const mockNavigation = {
  navigate: (...args: unknown[]) => mockNavigate(...args),
  setOptions: (...args: unknown[]) => mockSetOptions(...args),
  addListener: (...args: unknown[]) => (mockAddListener as jest.Mock)(...args),
  goBack: jest.fn(),
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);

/** While `promise` is set, every callable waits for it before running. */
export const mockCallGate: {promise: Promise<void> | null} = {promise: null};
jest.mock('@react-native-firebase/functions', () => {
  const real = require('../../__mocks__/firebase-modular/functions');
  return {
    ...real,
    httpsCallable: (fns: unknown, name: string) => {
      const call = real.httpsCallable(fns, name);
      return async (data: unknown) => {
        if (mockCallGate.promise) {
          await mockCallGate.promise;
        }
        return call(data);
      };
    },
  };
});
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

import EditMeetingMinutesScreen from '../screens/homegroup/EditMeetingMinutesScreen';
import {setCurrentUser} from '../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../__mocks__/firebase-modular/log';
import {flush} from './editMeetingMinutesQueries';
export {logger} from '../utils/logger';
export {failNext, getOpLog, seedDoc, setCurrentUser};

export const GROUP_ID = 'g-test';
export const GROUP_NAME = 'Test Group #1';
export const MEETING_ID = 'bm-test';
/** 2026-11-02 03:00 UTC: Nov 1 in Chicago, Nov 2 in UTC and Tokyo. */
export const MEETING_DATE = Date.UTC(2026, 10, 2, 3, 0);
export const RECORD = `business_meetings/${MEETING_ID}/minutes/record`;
export const USER_ID = 'u-test';

export const params = () => ({
  groupId: GROUP_ID,
  groupName: GROUP_NAME,
  businessMeetingId: MEETING_ID,
  meetingDate: MEETING_DATE,
});

/** A complete stored minutes record with fake content. */
export const fullRecord = (overrides: Record<string, unknown> = {}) => ({
  chair: 'Test Chair A',
  secretary: 'Test Secretary B',
  attendanceCount: 12,
  memberQuorum: true,
  openedAt: '7:01 PM',
  closedAt: '8:02 PM',
  openingPrayer: false,
  closingPrayer: false,
  treasuryReport: {
    openingBalance: 100.5,
    collection7thTradition: 20.25,
    expenses: 5,
    closingBalance: 115.75,
    prudentReserve: 50,
    notes: 'Test treasury note',
  },
  agendaItems: [
    {itemId: 'a1', title: 'Test Agenda 1', notes: 'N1', outcome: 'voted'},
  ],
  decisions: [
    {
      topic: 'Test Topic 1',
      motionText: 'Test motion',
      movedBy: 'Test Mover',
      secondedBy: 'Test Seconder',
      voteFor: 4,
      voteAgainst: 1,
      voteAbstain: 2,
      passed: false,
    },
  ],
  nextMeetingLocation: 'Test Room 2',
  announcements: 'Test announcement',
  ...overrides,
});

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

/** Mounts the screen and lets the minutes load finish. */
export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<EditMeetingMinutesScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

/** Mounts the screen without letting the minutes load resolve. */
export function renderPending(): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<EditMeetingMinutesScreen />);
  });
  mounted.push(tree);
  return tree;
}

export async function settle() {
  await act(async () => {
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

/**
 * Holds every callable until the returned release() runs, so a suite can see
 * the screen mid-save.
 */
export function holdCalls(): () => Promise<void> {
  let open!: () => void;
  mockCallGate.promise = new Promise<void>(resolve => {
    open = resolve;
  });
  return async () => {
    mockCallGate.promise = null;
    await act(async () => {
      open();
      await flush();
      await flush();
    });
  };
}

/** The options object of the latest navigation.setOptions call. */
export function lastOptions(): {title: string; headerRight: () => any} {
  const calls = mockSetOptions.mock.calls;
  return calls[calls.length - 1][0];
}

/** Renders the latest headerRight into its own tree. */
export function renderHeaderRight(): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(lastOptions().headerRight());
  });
  mounted.push(tree);
  return tree.root;
}

/** Every saveMeetingMinutes payload, in call order. */
export function savedPayloads(): any[] {
  return getOpLog()
    .filter(e => e.op === 'call' && e.path === 'saveMeetingMinutes')
    .map(e => e.data);
}

export function alertCalls(): any[][] {
  return (Alert.alert as jest.Mock).mock.calls;
}

/** Presses the button with `text` on the most recent Alert. */
export async function pressAlertButton(text: string) {
  const calls = alertCalls();
  const buttons = calls[calls.length - 1][2] as {
    text: string;
    onPress?: () => void;
  }[];
  const button = buttons.find(b => b.text === text);
  if (!button) {
    throw new Error(`no alert button ${text}`);
  }
  await act(async () => {
    button.onPress?.();
    await flush();
  });
}

let nowValue = 1000;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetOpLog();
    mockCallGate.promise = null;
    setCurrentUser({uid: USER_ID});
    Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
    Object.assign(mockRouteParams, params());
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    nowValue = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => (nowValue += 1));
  });
  afterEach(() => {
    unmountAll();
    mockCallGate.promise = null;
    jest.restoreAllMocks();
  });
}

export {act};
