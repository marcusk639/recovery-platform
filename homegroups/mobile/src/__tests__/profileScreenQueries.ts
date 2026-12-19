/**
 * Tree queries for the ProfileScreen characterization suites. Pure helpers
 * over react-test-renderer; the mocks live in profileScreenHarness.
 */
import {createHash} from 'crypto';
import {Alert, StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

const isHost = (n: ReactTestInstance) => typeof n.type === 'string';

/** Host nodes only, so a TouchableOpacity counts once, not twice. */
export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => isHost(n) && n.props.testID === id);

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

/** The nearest pressable ancestor of the Text that reads exactly `label`. */
export function pressableFor(root: ReactTestInstance, label: string, nth = 0) {
  const text = root.findAll(n => n.type === 'Text' && textOf(n) === label)[nth];
  let node: ReactTestInstance | null = text;
  while (node && !(isHost(node) && node.props.onClick !== undefined)) {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${label}"`);
  }
  return node;
}

/** Presses the touchable that wraps the given label (or has the testID). */
export async function press(root: ReactTestInstance, labelOrId: string) {
  const target = has(root, labelOrId)
    ? byTestID(root, labelOrId)[0]
    : pressableFor(root, labelOrId);
  await act(async () => {
    target.props.onClick();
    await flush();
  });
}

/** The section's Edit/Cancel toggle, found from the section title. */
export function editToggle(root: ReactTestInstance, title: string) {
  const pressables = (n: ReactTestInstance) =>
    n.findAll(c => isHost(c) && c.props.onClick !== undefined);
  // Climb from the title to the header row that also holds the toggle.
  let header: ReactTestInstance | null = root.findAll(
    n => n.type === 'Text' && textOf(n) === title,
  )[0];
  while (header && !pressables(header).length) {
    header = header.parent;
  }
  return pressables(header!)[0];
}

export async function toggleEdit(root: ReactTestInstance, title: string) {
  await act(async () => {
    editToggle(root, title).props.onClick();
    await flush();
  });
}

/** The Switch on the settings row whose label reads `label`. */
export function switchFor(root: ReactTestInstance, label: string) {
  let row: ReactTestInstance | null = root.findAll(
    n => n.type === 'Text' && textOf(n) === label,
  )[0];
  // Climb to the row: the first ancestor holding a Switch or its spinner.
  const holdsControl = (n: ReactTestInstance) =>
    n.findAll(c => c.props.onValueChange || c.type === 'ActivityIndicator')
      .length > 0;
  while (row && !holdsControl(row)) {
    row = row.parent;
  }
  return row!.findAll(n => n.props.onValueChange)[0] ?? null;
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

export async function typeInto(
  root: ReactTestInstance,
  placeholder: string,
  value: string,
) {
  const input = root.findAll(
    n => isHost(n) && n.props.placeholder === placeholder,
  )[0];
  await act(async () => {
    input.props.onChangeText(value);
  });
}

export const inputValue = (root: ReactTestInstance, placeholder: string) =>
  root.findAll(n => isHost(n) && n.props.placeholder === placeholder)[0]?.props
    .value;

export const alertCalls = () => (Alert.alert as jest.Mock).mock.calls;

/**
 * Stable JSON of the host tree's types, testIDs, flattened styles and icons:
 * the layout a user sees, minus the text (which suites pin separately).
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
        n.type === 'Icon' ? [n.props.name, n.props.size, n.props.color] : null,
      ]),
  );
}

export const layoutHash = (root: ReactTestInstance) =>
  createHash('sha1').update(layoutJson(root)).digest('hex');
