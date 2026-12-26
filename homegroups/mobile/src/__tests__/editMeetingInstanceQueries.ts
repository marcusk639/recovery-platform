/**
 * Tree queries and presses for the EditMeetingInstanceScreen suites. Specs
 * import these through editMeetingInstanceHarness.
 */
import {Alert} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const flush = () => new Promise(resolve => setImmediate(resolve));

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

export const pressText = (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

export const pressID = (root: ReactTestInstance, id: string) =>
  press(byTestID(root, id)[0]);

/** The Save button: the one pressable with a `disabled` prop but no testID. */
export const saveButton = (root: ReactTestInstance) =>
  root.findAll(
    n =>
      typeof n.props.onPress === 'function' &&
      'disabled' in n.props &&
      n.props.testID !== 'check-in-button',
  )[0];

export const inputFor = (root: ReactTestInstance, placeholder: string) =>
  root.findAll(
    n => n.type === 'TextInput' && n.props.placeholder === placeholder,
  )[0];

export const hasInput = (root: ReactTestInstance, placeholder: string) =>
  inputFor(root, placeholder) !== undefined;

export const valueOf = (root: ReactTestInstance, placeholder: string) =>
  inputFor(root, placeholder).props.value;

export async function typeInto(
  root: ReactTestInstance,
  placeholder: string,
  text: string,
) {
  await act(async () => {
    inputFor(root, placeholder).props.onChangeText(text);
    await flush();
  });
}

/** The Switch on the row whose label reads `label`. */
export function switchFor(root: ReactTestInstance, label: string) {
  let row: ReactTestInstance | null = textNode(root, label);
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

export const pickers = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'DateTimePicker');

export const picker = (root: ReactTestInstance, mode: 'date' | 'time') =>
  pickers(root).find(n => n.props.mode === mode);

/** Fires the open picker's onChange as the native picker would. */
export async function pick(
  root: ReactTestInstance,
  mode: 'date' | 'time',
  selected: Date | undefined,
) {
  const node = picker(root, mode);
  if (!node) {
    throw new Error(`no ${mode} picker open`);
  }
  await act(async () => {
    node.props.onChange({type: selected ? 'set' : 'dismissed'}, selected);
    await flush();
  });
}

/** The date and time button labels, in order. */
export const dateTimeLabels = (root: ReactTestInstance) => [
  textOf(
    pressableOf(root.findAll(n => n.props.name === 'calendar')[0]).findAll(
      n => n.type === 'Text',
    )[0],
  ),
  textOf(
    pressableOf(root.findAll(n => n.props.name === 'clock-outline')[0]).findAll(
      n => n.type === 'Text',
    )[0],
  ),
];

export const openDatePicker = (root: ReactTestInstance) =>
  press(root.findAll(n => n.props.name === 'calendar')[0]);

export const openTimePicker = (root: ReactTestInstance) =>
  press(root.findAll(n => n.props.name === 'clock-outline')[0]);

export const alertCalls = () =>
  (Alert.alert as jest.Mock).mock.calls.map(c => [c[0], c[1]]);
