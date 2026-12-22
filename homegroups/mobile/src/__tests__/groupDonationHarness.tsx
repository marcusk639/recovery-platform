/**
 * Shared harness for the GroupDonationScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert, AppState, Linking} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: mockGoBack}),
  useRoute: () => ({params: mockRouteParams, name: 'GroupDonation'}),
}));

export type MockState = {
  group: Record<string, unknown> | undefined;
  userData: {customerId?: string} | null;
  currentUser: {uid: string; displayName?: string | null} | null;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('react-redux', () => ({
  useSelector: (selector: (s: object) => unknown) => selector({}),
}));
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/authSlice', () => ({
  selectUser: () => null,
  selectUserData: () => mockState.userData,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  completeDonation: jest.fn((args: unknown) => ({
    type: 'groups/completeDonation',
    payload: args,
  })),
  selectGroupById: () => mockState.group,
}));
jest.mock('../store/slices/treasurySlice', () => ({
  addExternalDonation: jest.fn((args: unknown) => ({
    type: 'treasury/addExternal',
    payload: args,
  })),
}));
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      get currentUser() {
        return mockState.currentUser;
      },
    }),
  ),
);

// createStripePaymentIntent and the payment sheet.
export const mockCallable = jest.fn();
export const mockHttpsCallable = jest.fn((_name: string) => mockCallable);
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => mockHttpsCallable(name),
    }),
  ),
);
export const mockInitPaymentSheet = jest.fn();
export const mockPresentPaymentSheet = jest.fn();
jest.mock('@stripe/stripe-react-native', () => ({
  useStripe: () => ({
    initPaymentSheet: (...args: unknown[]) => mockInitPaymentSheet(...args),
    presentPaymentSheet: (...args: unknown[]) =>
      mockPresentPaymentSheet(...args),
  }),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import GroupDonationScreen from '../screens/homegroup/GroupDonationScreen';
import Clipboard from '@react-native-clipboard/clipboard';
export {completeDonation} from '../store/slices/groupsSlice';
export {addExternalDonation} from '../store/slices/treasurySlice';
export {Alert, Clipboard, Linking};

export const ok = {unwrap: () => Promise.resolve()};

// Live Linking 'url' and AppState 'change' listeners, so suites can emit
// events the way the OS would.
type Listener = (value: never) => void;
const listeners = {url: new Set<Listener>(), appState: new Set<Listener>()};
const subscribe = (set: Set<Listener>) => (_type: string, fn: Listener) => {
  set.add(fn);
  return {remove: () => set.delete(fn)};
};

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  Object.assign(mockState, {
    group: {id: 'g1', stripeConnectAccountId: null, paymentLinks: {}},
    userData: null,
    currentUser: null,
    ...overrides,
  });
}

/** Points the selector at a group with these links and Stripe account. */
export function withGroup(
  paymentLinks: Record<string, string> = {},
  stripeConnectAccountId: string | null = null,
) {
  mockState.group = {id: 'g1', stripeConnectAccountId, paymentLinks};
}

jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupDonationScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

const joined = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(joined);

/** The pressable (composite with onPress) whose testID or text matches. */
export function pressable(root: ReactTestInstance, idOrText: string) {
  const byId = root.findAll(
    n => n.props.testID === idOrText && typeof n.props.onPress === 'function',
  );
  if (byId.length) {
    return byId[0];
  }
  let node: ReactTestInstance | null =
    root.findAll(n => n.type === 'Text' && joined(n) === idOrText)[0] ?? null;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable "${idOrText}"`);
  }
  return node;
}

/** Presses and lets the resulting promise chain settle. */
export async function press(root: ReactTestInstance, idOrText: string) {
  const target = pressable(root, idOrText);
  await act(async () => {
    await target.props.onPress();
    await flush();
  });
}

/** Presses without waiting for the handler, for in-flight states. */
export async function tap(root: ReactTestInstance, idOrText: string) {
  const target = pressable(root, idOrText);
  await act(async () => {
    target.props.onPress();
    await flush();
  });
}

export async function typeInto(
  root: ReactTestInstance,
  id: string,
  text: string,
) {
  await act(async () => {
    byTestID(root, id)[0].props.onChangeText(text);
    await flush();
  });
}

export async function emitUrl(url: string) {
  await act(async () => {
    listeners.url.forEach(fn => (fn as (e: {url: string}) => void)({url}));
    await flush();
  });
}

export async function emitAppState(state: string) {
  await act(async () => {
    listeners.appState.forEach(fn => (fn as (s: string) => void)(state));
    await flush();
  });
}

export const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

/** The buttons of the first Alert.alert call with this title. */
export function alertButtons(title: string) {
  const call = (Alert.alert as jest.Mock).mock.calls.find(c => c[0] === title);
  if (!call) {
    throw new Error(`No alert "${title}"`);
  }
  return call[2] as {text: string; style?: string; onPress?: () => void}[];
}

export const confirmationVisible = (root: ReactTestInstance) =>
  has(root, 'confirmation-amount-input');

export function setUp() {
  beforeEach(() => {
    jest.useFakeTimers({doNotFake: ['setImmediate', 'nextTick']});
    jest.clearAllMocks();
    listeners.url.clear();
    listeners.appState.clear();
    mockDispatch.mockReturnValue(ok);
    mockCallable.mockResolvedValue({
      data: {clientSecret: 'pi_secret', donationId: 'don_1'},
    });
    mockInitPaymentSheet.mockResolvedValue({error: undefined});
    mockPresentPaymentSheet.mockResolvedValue({error: undefined});
    (Linking.canOpenURL as jest.Mock).mockResolvedValue(true);
    (Linking.openURL as jest.Mock).mockResolvedValue(undefined);
    (Linking.addEventListener as jest.Mock).mockImplementation(
      subscribe(listeners.url),
    );
    // RN's jest preset stubs AppState with no currentState; a device starts
    // in the foreground.
    (AppState as {currentState?: string}).currentState = 'active';
    (AppState.addEventListener as jest.Mock).mockImplementation(
      subscribe(listeners.appState),
    );
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Alert, 'prompt').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    resetState();
  });
  afterEach(() => {
    act(() => mounted.splice(0).forEach(tree => tree.unmount()));
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
}

export {act};
