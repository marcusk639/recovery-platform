/**
 * Shared harness for the MyRecoveryJourneyScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (plus react-native), which
 * guarantees the mocks are registered before the screen is evaluated.
 *
 * Fixtures are obviously fake: one made-up uid, made-up dates. Nothing here
 * or in the suites logs them.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {flush, restoreClock, pinClock} from './myRecoveryJourneyQueries';

export const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate}),
}));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);
// Host stand-ins: the chart's props (data, tickFormat, sizes) stay inspectable.
jest.mock('victory-native', () => ({
  VictoryChart: 'VictoryChart',
  VictoryBar: 'VictoryBar',
  VictoryAxis: 'VictoryAxis',
  VictoryTheme: {material: {name: 'material'}},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {setCurrentUser} from '../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
  seedQuery,
  Timestamp,
} from '../../__mocks__/firebase-modular/log';
import MyRecoveryJourneyScreen from '../screens/profile/MyRecoveryJourneyScreen';

export {failNext, getOpLog, seedDoc, seedQuery, Timestamp};

export const UID = 'test-uid-1';
export const USER_PATH = `users/${UID}`;
export const STEP_PATH = `users/${UID}/stepProgress/current`;
export const GRATITUDE_PATH = `users/${UID}/gratitudeEntries`;
export const ATTENDANCE_PATH = `users/${UID}/meetingAttendance`;

/** The default clock: a Tuesday afternoon, mid-month, mid-year. */
export const DEFAULT_NOW = '2026-06-16T15:00:00Z';

export const ts = (iso: string) => Timestamp.fromMillis(Date.parse(iso));

/** Seeds the user document (sobriety start, streak). */
export const seedUser = (data: Record<string, unknown>) =>
  seedDoc(USER_PATH, data);

export const seedSteps = (data: Record<string, unknown>) =>
  seedDoc(STEP_PATH, data);

/** One gratitude entry per date, keyed by its date as the model does. */
export const seedGratitude = (...dates: string[]) =>
  seedQuery(
    GRATITUDE_PATH,
    dates.map((date, i) => ({id: `${date}-${i}`, date})),
  );

/** One attendance record per ISO instant. */
export const seedAttendance = (...instants: string[]) =>
  seedQuery(
    ATTENDANCE_PATH,
    instants.map((iso, i) => ({id: `inst-${i}`, scheduledAt: ts(iso)})),
  );

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

/** Mounts without letting the reads settle: the loading state is visible. */
export function mount(): ReactTestInstance {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<MyRecoveryJourneyScreen />);
  });
  mounted.push(tree);
  return tree.root;
}

export async function settle() {
  await act(async () => {
    await flush();
    await flush();
  });
}

/** Mounts and lets every read settle. */
export async function render(): Promise<ReactTestInstance> {
  const root = mount();
  await settle();
  return root;
}

/** Re-pins the clock (and zone) for this test; call before render. */
export function setClock(iso: string, timeZone = 'UTC') {
  jest.restoreAllMocks();
  restoreClock();
  pinClock(iso, timeZone);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
}

export const alertCalls = () => (Alert.alert as jest.Mock).mock.calls;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetOpLog();
    setCurrentUser({uid: UID});
    setClock(DEFAULT_NOW);
  });
  afterEach(() => {
    act(() => mounted.splice(0).forEach(tree => tree.unmount()));
    setCurrentUser(null);
    jest.restoreAllMocks();
    restoreClock();
  });
}

export {act, setCurrentUser};
export * from './myRecoveryJourneyQueries';
