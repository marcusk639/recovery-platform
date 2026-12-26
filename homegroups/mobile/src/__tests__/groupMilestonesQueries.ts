/**
 * Tree queries, presses and clock/zone helpers for the GroupMilestonesScreen
 * suites. Specs import these through groupMilestonesHarness.
 */
import {Alert, Platform, Share, StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const GOLD = '#C9A84C';

export const flush = () => new Promise(resolve => setImmediate(resolve));
/** Fakes only the clock (Date and Date.now); timers stay real. */
export function setNow(iso: string) {
  jest.useFakeTimers({
    now: new Date(iso),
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
}

/**
 * Runs the device's local-time calls in `timeZone`. Jest's sandbox does not
 * pass process.env.TZ through, so the local readers are shimmed instead.
 */
export function useZone(timeZone: string) {
  const realLocaleDate = Date.prototype.toLocaleDateString;
  jest
    .spyOn(Date.prototype, 'toLocaleDateString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return realLocaleDate.call(this, locales, {timeZone, ...options});
    });
  const part = (d: Date, type: string) =>
    Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      })
        .formatToParts(d)
        .find(p => p.type === type)!.value,
    );
  jest
    .spyOn(Date.prototype, 'getFullYear')
    .mockImplementation(function (this: Date) {
      return part(this, 'year');
    });
  jest
    .spyOn(Date.prototype, 'getMonth')
    .mockImplementation(function (this: Date) {
      return part(this, 'month') - 1;
    });
  jest
    .spyOn(Date.prototype, 'getDate')
    .mockImplementation(function (this: Date) {
      return part(this, 'day');
    });
}

export const setOS = (os: 'ios' | 'android') =>
  jest.replaceProperty(Platform, 'OS', os);

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textsIn = (root: ReactTestInstance, id: string) =>
  texts(byTestID(root, id)[0]);

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const textNode = (root: ReactTestInstance, text: string) => {
  const node = root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];
  if (!node) {
    throw new Error(`no Text "${text}"`);
  }
  return node;
};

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

export const pressID = (root: ReactTestInstance, id: string) =>
  press(byTestID(root, id)[0]);

export const pressText = (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

export const modal = (root: ReactTestInstance, id: string) =>
  root.find(n => n.props.testID === id && n.props.visible !== undefined);

export const isOpen = (root: ReactTestInstance, id: string) =>
  modal(root, id).props.visible === true;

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

export const inputValue = (root: ReactTestInstance, id: string) =>
  byTestID(root, id)[0].props.value;

/** The milestone picker chip labelled `label`, and whether it is selected. */
/** The record modal's milestone chip labelled `label`, and its state. */
export function chip(root: ReactTestInstance, label: string) {
  const text = textNode(modal(root, 'record-milestone-modal'), label);
  const node = pressableOf(text);
  return {
    node,
    selected: StyleSheet.flatten(node.props.style).backgroundColor === GOLD,
    color: StyleSheet.flatten(text.props.style).color,
  };
}

export const pressChip = (root: ReactTestInstance, label: string) =>
  press(chip(root, label).node);

export const alertCalls = () =>
  (Alert.alert as jest.Mock).mock.calls.map(c => [c[0], c[1]]);

export const shareCalls = () =>
  (Share.share as jest.Mock).mock.calls.map(c => c[0]);

/** Opens the record modal from an upcoming row, then records the chip. */
export async function recordFor(root: ReactTestInstance, memberId: string) {
  await pressID(root, `upcoming-milestone-${memberId}`);
  await pressID(root, 'record-milestone-submit');
}
