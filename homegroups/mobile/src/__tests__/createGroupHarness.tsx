/**
 * Shared harness for the CreateGroupScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (plus react-native), which
 * guarantees the mocks are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {HeaderHeightContext} from '@react-navigation/elements';
import {flush, pressID, typeInto} from './createGroupQueries';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockReplace = jest.fn();
const mockNavigation = {
  navigate: mockNavigate,
  goBack: mockGoBack,
  replace: mockReplace,
};
export const mockRoute: {params: Record<string, any> | undefined} = {
  params: undefined,
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => mockRoute,
}));

export type MockState = {
  status: string;
  error: string | null;
  user: Record<string, any> | null;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupsStatus: () => mockState.status,
  selectGroupsError: () => mockState.error,
  createGroup: jest.fn((payload: unknown) => ({
    type: 'groups/create',
    payload,
  })),
}));
jest.mock('../store/slices/authSlice', () => ({
  selectUser: () => mockState.user,
}));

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
// Step 4's CreateGroupPaymentNotice fetches the live price on its own mock,
// so mockCallable stays the referral code's alone.
export const mockPriceCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => {
        mockHttpsCallable(name);
        return name === 'getGroupSubscriptionPrice'
          ? mockPriceCallable
          : mockCallable;
      },
    }),
  ),
);

/** What getGroupSubscriptionPrice returns unless a suite says otherwise. */
export const GROUP_PRICE = {
  unitAmount: 2400,
  currency: 'usd',
  interval: 'year',
};

/** How many times the flow called the applyReferralCode callable. */
export const referralCalls = () =>
  mockHttpsCallable.mock.calls.filter(([name]) => name === 'applyReferralCode')
    .length;

// Stubs render a host element named after the component, so the layout
// hashes see where it sits, and record their latest props so suites can
// drive their callbacks.
type Props = Record<string, any>;
export const mockProps: Record<string, Props[]> = {};
const mockStub =
  (name: string, keep: string[] = []) =>
  (props: Props) => {
    (mockProps[name] = mockProps[name] ?? []).push(props);
    const shown: Props = {};
    keep.forEach(k => (shown[k] = props[k]));
    return require('react').createElement(name, shown);
  };

export const mockCreatePaymentMethod = jest.fn();
jest.mock('@stripe/stripe-react-native', () => ({
  CardForm: (props: Record<string, any>) =>
    mockStub('CardForm', ['testID', 'style', 'cardStyle'])(props),
  useStripe: () => ({createPaymentMethod: mockCreatePaymentMethod}),
}));
jest.mock('../components/groups/DayPicker', () => ({
  __esModule: true,
  default: (p: Record<string, any>) => mockStub('DayPicker')(p),
}));
jest.mock('../components/groups/TimePicker', () => ({
  __esModule: true,
  default: (p: Record<string, any>) => mockStub('TimePicker')(p),
}));
jest.mock('../components/groups/LocationPicker', () => ({
  __esModule: true,
  default: (p: Record<string, any>) => mockStub('LocationPicker')(p),
}));
jest.mock('../components/common/DatePicker', () => ({
  __esModule: true,
  default: (p: Record<string, any>) => mockStub('DatePicker')(p),
}));

import CreateGroupScreen from '../screens/homegroup/CreateGroupScreen';
import {createGroup} from '../store/slices/groupsSlice';
export {createGroup};

/** The latest props a stubbed component received. */
export const lastProps = (name: string): Props => {
  const all = mockProps[name] ?? [];
  if (!all.length) {
    throw new Error(`${name} never rendered`);
  }
  return all[all.length - 1];
};

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockProps).forEach(k => delete mockProps[k]);
  mockRoute.params = undefined;
  mockAuth.currentUser = {uid: 'user1'};
  Object.assign(mockState, {
    status: 'idle',
    error: null,
    user: {id: 'user1'},
    ...overrides,
  });
}

// A suite's first full-screen render runs ~1s locally but can pass Jest's 5s
// default on a loaded CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

/** Renders the screen, under a stack header of `headerHeight` when given. */
export async function render(
  headerHeight?: number,
): Promise<ReactTestInstance> {
  const screen =
    headerHeight === undefined ? (
      <CreateGroupScreen />
    ) : (
      <HeaderHeightContext.Provider value={headerHeight}>
        <CreateGroupScreen />
      </HeaderHeightContext.Provider>
    );
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(screen);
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
    mounted.forEach(tree => tree.update(<CreateGroupScreen />));
    await flush();
  });
}

/** Calls a stub's latest callback prop inside act. */
export async function callProp(name: string, prop: string, ...args: any[]) {
  await act(async () => {
    lastProps(name)[prop](...args);
    await flush();
  });
}

export const next = (root: ReactTestInstance) =>
  pressID(root, 'create-group-next-button');
export const back = (root: ReactTestInstance) =>
  pressID(root, 'create-group-back-button');

/** Fills step 1 with valid values and presses Next. */
export async function toStep2(root: ReactTestInstance, name = 'Serenity') {
  await typeInto(root, 'Enter group name', name);
  await typeInto(root, 'Enter group description', 'A friendly group');
  await next(root);
}

/**
 * Picks a place in the latest LocationPicker, then waits out the screen's
 * 200 ms follow-up check so it cannot fire after the test.
 */
export async function pickLocation(location: Record<string, unknown>) {
  await callProp('LocationPicker', 'onLocationSelect', location);
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 210));
    await flush();
  });
}

export const ELM_STREET = {
  address: '1 Elm Street',
  city: 'Springfield',
  state: 'IL',
  zip: '62704',
  latitude: 39.78,
  longitude: -89.65,
};

/** A complete in-person meeting for the meeting being edited. */
export async function fillMeeting(root: ReactTestInstance) {
  await callProp('DayPicker', 'onSelectDay', 'monday');
  await callProp('TimePicker', 'onSelectTime', '7:00 PM');
  await typeInto(root, 'Enter location name', 'Hall');
  await pickLocation(ELM_STREET);
}

/** Steps 1-3 with valid values; lands on step 4. */
export async function toStep4(root: ReactTestInstance) {
  await toStep2(root);
  await fillMeeting(root);
  await next(root);
  await next(root);
}

export async function completeCard(complete = true) {
  await callProp('CardForm', 'onFormComplete', {complete});
}

/** From step 4: completes the card and presses Create Group. */
export async function submit(root: ReactTestInstance) {
  await completeCard();
  await next(root);
}

/** The argument of the latest createGroup action. */
export const submitted = (): Record<string, any> => {
  const calls = (createGroup as unknown as jest.Mock).mock.calls;
  if (!calls.length) {
    throw new Error('createGroup was never called');
  }
  return calls[calls.length - 1][0];
};

export const PAYMENT_METHOD = {paymentMethod: {id: 'pm_1'}, error: undefined};

/** Fakes only Date, pinned to `iso`; promises and timers stay real. */
export function fakeClock(iso: string) {
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
  jest.setSystemTime(new Date(iso));
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export function setUp() {
  beforeEach(async () => {
    jest.clearAllMocks();
    // A pending create-group attempt ID persists per user; start clean.
    await require('@react-native-async-storage/async-storage').clear();
    mockDispatch.mockImplementation(action => action);
    mockCallable.mockResolvedValue({data: {}});
    mockPriceCallable.mockResolvedValue({data: GROUP_PRICE});
    mockCreatePaymentMethod.mockResolvedValue(PAYMENT_METHOD);
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    // The screen logs in development; the suites pin what the user sees.
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
export {logger} from '../utils/logger';
export * from './createGroupQueries';
