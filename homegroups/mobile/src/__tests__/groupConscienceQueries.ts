/**
 * Tree queries and a time-zone shim for the GroupConscienceScreen suites.
 * Mock-free, so it can be imported alongside groupConscienceHarness.
 */
import {StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

/**
 * Runs the device's local-time calls in `timeZone`. Jest's sandbox does not
 * pass process.env.TZ through, so the local readers date-fns' format uses
 * (year, month, day, hours, minutes) are shimmed instead. Install it inside
 * the test or in beforeEach: the harness restores all spies after each test.
 */
export function useZone(timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  });
  const part = (d: Date, type: string) =>
    Number(fmt.formatToParts(d).find(p => p.type === type)!.value);
  const shim = (name: keyof Date, read: (d: Date) => number) =>
    jest
      .spyOn(Date.prototype, name as 'getDate')
      .mockImplementation(function (this: Date) {
        return read(this);
      });
  shim('getFullYear', d => part(d, 'year'));
  shim('getMonth', d => part(d, 'month') - 1);
  shim('getDate', d => part(d, 'day'));
  shim('getHours', d => part(d, 'hour'));
  shim('getMinutes', d => part(d, 'minute'));
}

/** Host nodes (not composite wrappers) with this testID. */
export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const one = (root: ReactTestInstance, id: string) => {
  const found = byTestID(root, id);
  if (found.length !== 1) {
    throw new Error(`expected one ${id}, found ${found.length}`);
  }
  return found[0];
};

export const textOf = (node: ReactTestInstance): string =>
  node.children
    .map(c => (typeof c === 'string' ? c : textOf(c)))
    .join('');

/** Every host Text's full text (nested Texts included in their parent). */
export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textsIn = (root: ReactTestInstance, id: string) =>
  texts(one(root, id));

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

/** Raw string children rendered outside any Text (an error on device). */
export const bareStrings = (root: ReactTestInstance) =>
  root
    .findAll(n => typeof n.type === 'string' && n.type !== 'Text')
    .flatMap(n => n.children.filter(c => typeof c === 'string'));

export const styleOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) ?? {};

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

export const isDisabled = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && n.props.onPress)[0].props
    .disabled === true;

/** Presses like a finger would: a disabled pressable is an error, not a no-op. */
export async function pressID(root: ReactTestInstance, id: string) {
  const pressable = root.findAll(
    n => n.props.testID === id && typeof n.props.onPress === 'function',
  )[0];
  if (!pressable) {
    throw new Error(`no pressable ${id}`);
  }
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await pressable.props.onPress();
    await new Promise(resolve => setImmediate(resolve));
  });
}

/** Presses without awaiting the handler, for in-flight assertions. */
export function startPressID(root: ReactTestInstance, id: string) {
  const pressable = root.findAll(
    n => n.props.testID === id && typeof n.props.onPress === 'function',
  )[0];
  let pending: unknown;
  act(() => {
    pending = pressable.props.onPress();
  });
  return pending as Promise<void>;
}
