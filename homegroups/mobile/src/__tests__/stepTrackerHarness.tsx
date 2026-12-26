/**
 * Shared harness for the StepTrackerScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (plus react-native), which
 * guarantees the mocks are registered before the screen is evaluated.
 *
 * Every fixture is obviously fake: step progress and notes are recovery data.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {flush} from './stepTrackerQueries';

export const mockNavigation = {setOptions: jest.fn()};
export const mockRoute: {params?: Record<string, unknown>} = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => mockRoute,
}));

export type FakeTimestamp = {toDate: () => Date};
export type CompletedFixture = {
  step: number;
  completedAt: unknown;
  durationDays: number;
};
export type ProgressFixture = {
  currentStep: number;
  startedAt: unknown;
  completedSteps: CompletedFixture[];
  sponsorId?: string;
  allowSponsorAccess: boolean;
};
export type NoteFixture = {step: number; content: string; isPrivate: boolean};
export type MockState = {
  progress: ProgressFixture | null;
  notes: Record<number, NoteFixture>;
  loading: boolean;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
// The selectors mirror stepWorkSlice's, read from mockState.
jest.mock('../store/slices/stepWorkSlice', () => {
  const action = (type: string) =>
    jest.fn((payload?: unknown) => ({type, payload}));
  return {
    loadStepProgress: action('stepWork/loadStepProgress'),
    loadStepNotes: action('stepWork/loadStepNotes'),
    updateCurrentStep: action('stepWork/updateCurrentStep'),
    completeStep: action('stepWork/completeStep'),
    saveStepNote: action('stepWork/saveStepNote'),
    selectCurrentStep: () => mockState.progress?.currentStep ?? 1,
    selectCompletedSteps: () => mockState.progress?.completedSteps ?? [],
    selectStepProgress: () => mockState.progress,
    selectStepWorkLoading: () => mockState.loading,
    selectStepNote: (step: number) => () => mockState.notes[step],
  };
});

export const mockAuth: {currentUser: {uid: string} | null} = {
  currentUser: null,
};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  ),
);

export const mockHttpsCallable = jest.fn();
export const mockCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => {
        mockHttpsCallable(name);
        return mockCallable;
      },
    }),
  ),
);
jest.mock('@react-native-vector-icons/ionicons/static', () => 'Icon');

import StepTrackerScreen from '../screens/profile/StepTrackerScreen';
export {
  completeStep,
  loadStepNotes,
  loadStepProgress,
  saveStepNote,
  updateCurrentStep,
} from '../store/slices/stepWorkSlice';

export const ok = {unwrap: () => Promise.resolve()};
export const failWith = (reason: unknown) => ({
  unwrap: () => Promise.reject(reason),
});

/** A dispatch result whose unwrap() settles only when the test says so. */
export function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {result: {unwrap: () => promise}, resolve, reject};
}

/** What dispatch returns for each action type; anything else gets `ok`. */
export const mockResults: Record<string, unknown> = {};

/** A Firestore-Timestamp look-alike for the given instant. */
export const ts = (iso: string): FakeTimestamp => ({
  toDate: () => new Date(iso),
});

// Noon UTC, so the formatted day is the same in every zone from -11 to +11.
export const STARTED_AT = '2026-03-01T12:00:00.000Z';

export const progressFixture = (
  overrides: Partial<ProgressFixture> = {},
): ProgressFixture => ({
  currentStep: 3,
  startedAt: ts(STARTED_AT),
  completedSteps: [
    {step: 1, completedAt: ts('2026-01-10T12:00:00.000Z'), durationDays: 9},
    {step: 2, completedAt: ts('2026-02-20T12:00:00.000Z'), durationDays: 41},
  ],
  sponsorId: 'fake-sponsor-uid',
  allowSponsorAccess: false,
  ...overrides,
});

export const noteFixture = (
  step: number,
  overrides: Partial<NoteFixture> = {},
): NoteFixture => ({
  step,
  content: `Fixture note for step ${step}`,
  isPrivate: true,
  ...overrides,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockResults).forEach(k => delete mockResults[k]);
  mockAuth.currentUser = {uid: 'fake-own-uid'};
  mockRoute.params = undefined;
  Object.assign(mockState, {
    progress: progressFixture(),
    notes: {},
    loading: false,
    ...overrides,
  });
}

jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

/** Mounts the screen with the given route params (undefined = none). */
export async function render(
  params?: Record<string, unknown>,
): Promise<ReactTestInstance> {
  mockRoute.params = params;
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<StepTrackerScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

/**
 * Replaces store state after mount and re-renders every mounted screen, as a
 * Redux store update would.
 */
export async function updateState(changes: Partial<MockState>) {
  Object.assign(mockState, changes);
  await act(async () => {
    mounted.forEach(tree => tree.update(<StepTrackerScreen />));
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockImplementation(
      (a: {type: string}) => mockResults[a.type] ?? ok,
    );
    mockCallable.mockResolvedValue({data: {}});
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

/** The buttons of the nth Alert.alert call. */
export const alertButtons = (nth = 0) =>
  (Alert.alert as jest.Mock).mock.calls[nth][2] as {
    text: string;
    style?: string;
    onPress?: () => Promise<void> | void;
  }[];

/** Presses the alert button labelled `text` and lets it settle. */
export async function pressAlertButton(text: string, nth = 0) {
  const button = alertButtons(nth).find(b => b.text === text)!;
  await act(async () => {
    await button.onPress?.();
    await flush();
  });
}

/**
 * Presses the alert button but returns while its handler is still awaiting,
 * so a suite can look at the in-flight state; await `running` inside act.
 * (Wrapped in an object: returning the promise itself would wait for it.)
 */
export async function startAlertButton(text: string, nth = 0) {
  const button = alertButtons(nth).find(b => b.text === text)!;
  let running!: Promise<void> | void;
  await act(async () => {
    running = button.onPress?.();
    await flush();
  });
  return {running};
}

export {act};
export * from './stepTrackerQueries';
