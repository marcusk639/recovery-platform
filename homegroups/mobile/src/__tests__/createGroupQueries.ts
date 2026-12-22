/**
 * Tree queries for the CreateGroupScreen characterization suites. Pure
 * helpers over react-test-renderer; the mocks live in createGroupHarness.
 * Adapted from profileManagementQueries, kept separate so the split PRs do
 * not touch the same file.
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

/** The text of every outermost Text, nested Text folded into its parent. */
export const texts = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Text')
    .filter(n => {
      let p = n.parent;
      while (p) {
        if (p.type === 'Text') {
          return false;
        }
        p = p.parent;
      }
      return true;
    })
    .map(flatText);

function flatText(n: ReactTestInstance): string {
  return n.children
    .map(c => (typeof c === 'string' ? c : flatText(c)))
    .join('');
}

export const hasText = (root: ReactTestInstance, label: string) =>
  texts(root).includes(label);

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => isHost(n) && n.props.testID === id);

/** The nearest pressable ancestor of the Text that reads exactly `label`. */
export function pressableFor(root: ReactTestInstance, label: string, nth = 0) {
  const text = root.findAll(n => n.type === 'Text' && flatText(n) === label)[
    nth
  ];
  let node: ReactTestInstance | null = text ?? null;
  while (node && !(isHost(node) && node.props.onClick !== undefined)) {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${label}"`);
  }
  return node;
}

const pressNode = async (target: ReactTestInstance) => {
  await act(async () => {
    target.props.onClick();
    await flush();
  });
};

/** Presses the touchable that wraps the given label. Honors `disabled`. */
export const press = (root: ReactTestInstance, label: string, nth = 0) =>
  pressNode(pressableFor(root, label, nth));

/** Presses the touchable with the given testID. Honors `disabled`. */
export const pressID = (root: ReactTestInstance, id: string) =>
  pressNode(byTestID(root, id)[0]);

export const isDisabled = (root: ReactTestInstance, label: string, nth = 0) =>
  pressableFor(root, label, nth).props.accessibilityState?.disabled === true;

export const isIDDisabled = (root: ReactTestInstance, id: string) =>
  byTestID(root, id)[0].props.accessibilityState?.disabled === true;

const inputFor = (root: ReactTestInstance, placeholder: string, nth = 0) =>
  root.findAll(n => isHost(n) && n.props.placeholder === placeholder)[nth];

export async function typeInto(
  root: ReactTestInstance,
  placeholder: string,
  value: string,
) {
  const input = inputFor(root, placeholder);
  if (!input) {
    throw new Error(`No input with placeholder "${placeholder}"`);
  }
  await act(async () => {
    input.props.onChangeText(value);
  });
}

export const inputProps = (root: ReactTestInstance, placeholder: string) =>
  inputFor(root, placeholder)?.props;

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

export const alertCalls = () => (Alert.alert as jest.Mock).mock.calls;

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
        sortKeys(StyleSheet.flatten(n.props.cardStyle) ?? null),
        sortKeys(n.props.trackColor ?? null),
        n.props.thumbColor ?? null,
        n.props.color ?? null,
        n.props.size ?? null,
      ]),
  );
}

export const layoutHash = (root: ReactTestInstance) =>
  createHash('sha1').update(layoutJson(root)).digest('hex');
