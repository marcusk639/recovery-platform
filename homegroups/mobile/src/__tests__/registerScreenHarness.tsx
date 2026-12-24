/**
 * Shared harness for the RegisterScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (plus react-native), which
 * guarantees the mocks are registered before the screen is evaluated.
 *
 * The auth service is mocked at the module the screen imports, so each suite
 * pins exactly which auth call fires and with what payload. The date picker
 * and social buttons render as bare host elements carrying their props.
 */
import React from 'react';
import {
  Alert,
  Linking,
  Platform,
  StyleSheet,
  Switch,
  TouchableOpacity,
} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockRegisterWithEmail = jest.fn();
export const mockSignInWithGoogle = jest.fn();
export const mockSignInWithApple = jest.fn();
jest.mock('../services/firebase/auth', () => ({
  registerWithEmail: (...args: unknown[]) => mockRegisterWithEmail(...args),
  signInWithGoogle: (...args: unknown[]) => mockSignInWithGoogle(...args),
  signInWithApple: (...args: unknown[]) => mockSignInWithApple(...args),
}));
jest.mock('../components/common/DatePicker', () => 'DatePicker');
jest.mock(
  '../components/common/SocialSignInButton',
  () => 'SocialSignInButton',
);

import RegisterScreen from '../screens/auth/RegisterScreen';
import {Button} from '../components/common/Button';
import {Input} from '../components/common/Input';

export const mockNavigate = jest.fn();

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const ORIGINAL_OS = Platform.OS;
const mounted: renderer.ReactTestRenderer[] = [];
export let alertSpy: jest.SpyInstance;
export let openURLSpy: jest.SpyInstance;

export function setup() {
  jest.clearAllMocks();
  Platform.OS = ORIGINAL_OS;
  mockRegisterWithEmail.mockResolvedValue(undefined);
  mockSignInWithGoogle.mockResolvedValue(undefined);
  mockSignInWithApple.mockResolvedValue(undefined);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  openURLSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
}

export function teardown() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
  Platform.OS = ORIGINAL_OS;
  jest.restoreAllMocks();
}

const flush = () => new Promise(resolve => setImmediate(resolve));

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  const navigation = {navigate: mockNavigate} as any;
  await act(async () => {
    tree = renderer.create(<RegisterScreen navigation={navigation} />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

// ---- queries ---------------------------------------------------------------

export const textOf = (node: ReactTestInstance): string =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) => {
  const hit = root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];
  if (!hit) {
    throw new Error(`no Text "${text}"`);
  }
  return hit;
};

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const flat = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) ?? {};

/** The Input component (not its inner TextInput) with this testID. */
export const field = (root: ReactTestInstance, id: string) =>
  root.find(n => n.type === Input && n.props.testID === id);

export const buttons = (root: ReactTestInstance, title: string) =>
  root.findAll(n => n.type === Button && n.props.title === title);

export const button = (root: ReactTestInstance, title: string) => {
  const hits = buttons(root, title);
  if (hits.length !== 1) {
    throw new Error(`${hits.length} "${title}" buttons`);
  }
  return hits[0];
};

export const buttonById = (root: ReactTestInstance, id: string) =>
  root.find(n => n.type === Button && n.props.testID === id);

export const social = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'SocialSignInButton');

export const datePicker = (root: ReactTestInstance) =>
  root.find(n => n.type === 'DatePicker');

/** The nearest ancestor of a node matching a predicate. */
export function ancestor(
  node: ReactTestInstance,
  test: (n: ReactTestInstance) => boolean,
): ReactTestInstance {
  let current: ReactTestInstance | null = node.parent;
  while (current && !test(current)) {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no matching ancestor');
  }
  return current;
}

/** The Switch in the same row as a label. */
export const switchFor = (root: ReactTestInstance, label: string) =>
  ancestor(
    textNode(root, label),
    n => n.findAll(m => m.type === Switch).length > 0,
  ).find(m => m.type === Switch);

/** The checkbox row (a TouchableOpacity) holding a link text. */
export const checkboxFor = (root: ReactTestInstance, linkText: string) =>
  ancestor(textNode(root, linkText), n => n.type === TouchableOpacity);

/** The touchable with this testID (the composite, not its host view). */
export const touchable = (root: ReactTestInstance, id: string) =>
  root.find(n => n.type === TouchableOpacity && n.props.testID === id);

// ---- actions ---------------------------------------------------------------

/** Presses like a finger would: a disabled control is an error, not a no-op. */
export async function press(node: ReactTestInstance) {
  if (node.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await node.props.onPress();
    await flush();
  });
}

/** Presses without waiting for the handler, for a call left pending. */
export async function pressAndHold(node: ReactTestInstance) {
  if (node.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    node.props.onPress();
    await flush();
  });
}

/** Runs a step (e.g. resolving a pending call) and lets the screen settle. */
export async function settle(step: () => void) {
  await act(async () => {
    step();
    await flush();
  });
}

export async function type(root: ReactTestInstance, id: string, text: string) {
  await act(async () => {
    field(root, id).props.onChangeText(text);
  });
}

export async function toggle(node: ReactTestInstance) {
  await act(async () => {
    node.props.onValueChange(!node.props.value);
  });
}

export const VALID = {
  email: 'test@example.com',
  password: 'abcdefg1',
  displayName: 'Sam',
};

export async function fillStep1(
  root: ReactTestInstance,
  {email = VALID.email, password = VALID.password, confirm = password} = {},
) {
  await type(root, 'register-email-input', email);
  await type(root, 'register-password-input', password);
  await type(root, 'register-confirm-password-input', confirm);
}

/** Renders and advances to step 2 with valid credentials. */
export async function atStep2() {
  const root = await render();
  await fillStep1(root);
  await press(buttonById(root, 'register-next-button'));
  return root;
}

/** Renders and advances to step 3 with valid credentials and name. */
export async function atStep3(displayName = VALID.displayName) {
  const root = await atStep2();
  await type(root, 'register-displayname-input', displayName);
  await press(buttonById(root, 'register-continue-button'));
  return root;
}

export async function agreeToBoth(root: ReactTestInstance) {
  await press(touchable(root, 'register-terms-checkbox'));
  await press(checkboxFor(root, 'Privacy Policy'));
}

export const stepTitle = (root: ReactTestInstance) =>
  ['Create Your Account', 'Your Profile', 'Terms of Service & Privacy'].filter(
    t => texts(root).includes(t),
  );

export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

export {act};
