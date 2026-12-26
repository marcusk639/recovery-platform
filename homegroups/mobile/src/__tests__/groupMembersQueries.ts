/**
 * Tree queries and clock helpers for the GroupMembersScreen suites. No
 * jest.mock calls here: those live in groupMembersHarness.tsx.
 */
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

/**
 * Runs the device's local-date formatting in `timeZone`. Jest's sandbox does
 * not pass process.env.TZ through, so toLocaleDateString is shimmed instead.
 * Call it from a test or beforeEach (the harness restores mocks afterEach);
 * a later call in the same test replaces the zone.
 */
const realLocaleDate = Date.prototype.toLocaleDateString;
export function useZone(timeZone: string) {
  jest
    .spyOn(Date.prototype, 'toLocaleDateString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return realLocaleDate.call(this, locales, {timeZone, ...options});
    });
}

/** Fakes only the clock (`new Date()`), so setImmediate-based flushes run. */
export function freezeNow(iso: string) {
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

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const textsIn = (root: ReactTestInstance, id: string) =>
  texts(byTestID(root, id)[0]);

export const textNode = (root: ReactTestInstance, text: string) => {
  const node = root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];
  if (!node) {
    throw new Error(`no text ${text}`);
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

export async function pressID(root: ReactTestInstance, id: string) {
  await press(byTestID(root, id)[0]);
}

export const pressText = (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

/** The list's RefreshControl props ({refreshing, onRefresh}). */
export const refreshControl = (root: ReactTestInstance) =>
  root.findAll(
    n => n.props.testID === 'group-members-list' && n.props.refreshControl,
  )[0].props.refreshControl.props;

/** The admin-removal Modal (always mounted; `visible` says if it shows). */
export const removalModal = (root: ReactTestInstance) =>
  root.findAll(
    n => n.props.animationType === 'slide' && 'onRequestClose' in n.props,
  )[0];

export const reasonInput = (root: ReactTestInstance) =>
  root.findAll(
    n =>
      n.type === 'TextInput' &&
      n.props.placeholder === 'Reason for removal (required)',
  )[0];

export async function typeReason(root: ReactTestInstance, text: string) {
  await act(async () => {
    reasonInput(root).props.onChangeText(text);
  });
}

/** The Start Vote pressable (found through its label, either wording). */
export const startVoteButton = (root: ReactTestInstance) => {
  const label = root.findAll(
    n =>
      n.type === 'Text' && ['Start Vote', 'Initiating...'].includes(textOf(n)),
  )[0];
  return pressableOf(label);
};
