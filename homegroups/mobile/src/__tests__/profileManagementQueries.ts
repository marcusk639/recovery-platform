/**
 * Tree queries for the ProfileManagementScreen characterization suites. Pure
 * helpers over react-test-renderer; the mocks live in
 * profileManagementHarness. Adapted from profileScreenQueries (#402), kept
 * separate so the two PRs do not touch the same file.
 */
import {createHash} from 'crypto';
import {Alert, StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

const isHost = (n: ReactTestInstance) => typeof n.type === 'string';

/** Every host node that carries a testID. */
export const testIDs = (root: ReactTestInstance) =>
  root
    .findAll(n => isHost(n) && n.props.testID !== undefined)
    .map(n => n.props.testID);

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const hasText = (root: ReactTestInstance, label: string) =>
  texts(root).includes(label);

/** The nearest pressable ancestor of the Text that reads exactly `label`. */
export function pressableFor(root: ReactTestInstance, label: string, nth = 0) {
  const text = root.findAll(n => n.type === 'Text' && textOf(n) === label)[nth];
  let node: ReactTestInstance | null = text ?? null;
  while (node && !(isHost(node) && node.props.onClick !== undefined)) {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${label}"`);
  }
  return node;
}

/** Presses the touchable that wraps the given label. Honors `disabled`. */
export async function press(root: ReactTestInstance, label: string, nth = 0) {
  const target = pressableFor(root, label, nth);
  await act(async () => {
    target.props.onClick();
    await flush();
  });
}

export const isDisabled = (root: ReactTestInstance, label: string, nth = 0) =>
  pressableFor(root, label, nth).props.accessibilityState?.disabled === true;

/** The field's Edit/Cancel toggle, found from the field label. */
export function editToggle(root: ReactTestInstance, label: string) {
  const pressables = (n: ReactTestInstance) =>
    n.findAll(c => isHost(c) && c.props.onClick !== undefined);
  let header: ReactTestInstance | null = root.findAll(
    n => n.type === 'Text' && textOf(n) === label,
  )[0];
  while (header && !pressables(header).length) {
    header = header.parent;
  }
  return pressables(header!)[0];
}

export async function toggleEdit(root: ReactTestInstance, label: string) {
  await act(async () => {
    editToggle(root, label).props.onClick();
    await flush();
  });
}

/** The Switch on the row whose label reads `label`. */
export function switchFor(root: ReactTestInstance, label: string) {
  let row: ReactTestInstance | null = root.findAll(
    n => n.type === 'Text' && textOf(n) === label,
  )[0];
  while (row && !row.findAll(c => c.props.onValueChange).length) {
    row = row.parent;
  }
  return row!.findAll(n => n.props.onValueChange)[0];
}

export async function flipSwitch(
  root: ReactTestInstance,
  label: string,
  value: boolean,
) {
  const sw = switchFor(root, label);
  await act(async () => {
    sw.props.onValueChange(value);
    await flush();
  });
}

const inputFor = (root: ReactTestInstance, placeholder: string) =>
  root.findAll(n => isHost(n) && n.props.placeholder === placeholder)[0];

export async function typeInto(
  root: ReactTestInstance,
  placeholder: string,
  value: string,
) {
  const input = inputFor(root, placeholder);
  await act(async () => {
    input.props.onChangeText(value);
  });
}

export const inputProps = (root: ReactTestInstance, placeholder: string) =>
  inputFor(root, placeholder)?.props;

export const alertCalls = () => (Alert.alert as jest.Mock).mock.calls;

/** Presses the button `text` of the most recent Alert. */
export async function pressAlertButton(text: string) {
  const calls = alertCalls();
  const buttons = calls[calls.length - 1][2] as Array<{
    text: string;
    onPress?: () => unknown;
  }>;
  const button = buttons.find(b => b.text === text);
  if (!button) {
    throw new Error(`No "${text}" button on the last alert`);
  }
  await act(async () => {
    button.onPress?.();
    await flush();
  });
}

/**
 * Stable JSON of the host tree's types, testIDs and flattened styles: the
 * layout a user sees, minus the text (which suites pin separately).
 */
export function layoutJson(root: ReactTestInstance): string {
  const sortKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(sortKeys);
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map(k => [k, sortKeys((value as Record<string, unknown>)[k])]),
      );
    }
    return value;
  };
  return JSON.stringify(
    root
      .findAll(isHost)
      .map(n => [
        n.type,
        n.props.testID ?? null,
        sortKeys(StyleSheet.flatten(n.props.style) ?? null),
        sortKeys(n.props.trackColor ?? null),
        n.props.thumbColor ?? null,
      ]),
  );
}

export const layoutHash = (root: ReactTestInstance) =>
  createHash('sha1').update(layoutJson(root)).digest('hex');
