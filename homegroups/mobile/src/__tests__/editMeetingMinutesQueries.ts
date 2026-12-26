/**
 * Tree queries and input helpers for the EditMeetingMinutesScreen suites.
 * Pure helpers only: no jest.mock here (those live in the harness).
 */
import {StyleSheet, Switch, TextInput} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

/**
 * Runs the device's local-time calls in `timeZone`. Jest's sandbox does not
 * pass process.env.TZ through, so the local readers date-fns uses are
 * shimmed instead. Call it inside a test (after setUp's beforeEach), because
 * the harness restores all spies after each test.
 */
export function useZone(timeZone: string) {
  const part = (d: Date, kind: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
      weekday: 'short',
    })
      .formatToParts(d)
      .find(p => p.type === kind)!.value;
  const num = (d: Date, kind: string) => Number(part(d, kind));
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  jest
    .spyOn(Date.prototype, 'getFullYear')
    .mockImplementation(function (this: Date) {
      return num(this, 'year');
    });
  jest
    .spyOn(Date.prototype, 'getMonth')
    .mockImplementation(function (this: Date) {
      return num(this, 'month') - 1;
    });
  jest
    .spyOn(Date.prototype, 'getDate')
    .mockImplementation(function (this: Date) {
      return num(this, 'day');
    });
  jest.spyOn(Date.prototype, 'getDay').mockImplementation(function (this: Date) {
    return WEEKDAYS.indexOf(part(this, 'weekday'));
  });
  jest
    .spyOn(Date.prototype, 'getHours')
    .mockImplementation(function (this: Date) {
      return num(this, 'hour');
    });
}

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNodes = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text);

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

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

/** Presses without waiting for the handler to finish (for held callables). */
export async function pressAndLeave(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    pressable.props.onPress();
    await flush();
  });
}

export const byID =(root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && n.props.onPress !== undefined)[0];

export async function pressID(root: ReactTestInstance, id: string) {
  await press(byID(root, id));
}

export async function pressText(root: ReactTestInstance, text: string, i = 0) {
  await press(textNodes(root, text)[i]);
}

export const inputs = (root: ReactTestInstance) =>
  root.findAllByType(TextInput);

/** The `i`th TextInput with this placeholder. */
export function input(
  root: ReactTestInstance,
  placeholder: string,
  i = 0,
): ReactTestInstance {
  const found = inputs(root).filter(n => n.props.placeholder === placeholder);
  if (!found[i]) {
    throw new Error(`no input "${placeholder}" #${i}`);
  }
  return found[i];
}

/** The treasury inputs in screen order (all share the "0.00" placeholder). */
export const TREASURY_ORDER = [
  'opening',
  'collection',
  'expenses',
  'closing',
  'reserve',
] as const;
export const treasuryInput = (
  root: ReactTestInstance,
  which: (typeof TREASURY_ORDER)[number],
) => input(root, '0.00', TREASURY_ORDER.indexOf(which));

/** Vote count inputs: the number pads without a placeholder, 3 per decision. */
export const voteInputs = (root: ReactTestInstance) =>
  inputs(root).filter(
    n => n.props.keyboardType === 'number-pad' && !n.props.placeholder,
  );

export async function type(node: ReactTestInstance, text: string) {
  await act(async () => {
    node.props.onChangeText(text);
  });
}

export const switches = (root: ReactTestInstance) =>
  root.findAllByType(Switch);

/** Switch order: quorum, opening prayer, closing prayer, then one per decision. */
export async function toggle(node: ReactTestInstance, value: boolean) {
  await act(async () => {
    node.props.onValueChange(value);
  });
}

/** The remove (close icon) pressables in screen order: agenda, then decisions. */
export const removeButtons = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Icon' && n.props.name === 'close')
    .map(pressableOf);

export const styleOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) || {};

export const isSpinning = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator').length > 0;
