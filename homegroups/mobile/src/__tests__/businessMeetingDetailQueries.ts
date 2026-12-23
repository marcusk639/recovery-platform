/**
 * Tree queries and interactions for the BusinessMeetingDetailScreen
 * characterization suites. Suites import these through
 * businessMeetingDetailHarness, which re-exports them.
 */
import {Alert, Linking, Text, TextInput} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type !== 'string');

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === Text).map(textOf);

/** Every Icon's props, in render order. */
export const icons = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon').map(n => n.props as IconProps);
type IconProps = {name: string; size: number; color: string};

const pressableAround = (start: ReactTestInstance, what: string) => {
  let node: ReactTestInstance | null = start;
  while (node && typeof node.props.onPress !== 'function') {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around ${what}`);
  }
  return node;
};

/** The nearest pressable ancestor of the Text that reads exactly `text`. */
export const pressableWithText = (root: ReactTestInstance, text: string) =>
  pressableAround(
    root.find(n => n.type === Text && textOf(n) === text),
    `"${text}"`,
  );

/** The nearest pressable ancestor of the n-th Icon named `name`. */
export const pressableWithIcon = (
  root: ReactTestInstance,
  name: string,
  index = 0,
) =>
  pressableAround(
    root.findAll(n => n.type === 'Icon' && n.props.name === name)[index],
    `icon ${name}`,
  );

export async function press(node: ReactTestInstance) {
  await act(async () => {
    node.props.onPress();
    await new Promise(resolve => setImmediate(resolve));
  });
}

export const pressID = (root: ReactTestInstance, id: string) =>
  press(byTestID(root, id)[0]);

export const pressText = (root: ReactTestInstance, text: string) =>
  press(pressableWithText(root, text));

export const pressIcon = (root: ReactTestInstance, name: string, index = 0) =>
  press(pressableWithIcon(root, name, index));

export function type(input: ReactTestInstance, value: string) {
  act(() => input.props.onChangeText(value));
}

export const minutesInput = (root: ReactTestInstance) =>
  root.find(
    n =>
      n.type === TextInput &&
      n.props.placeholder === 'Enter meeting minutes...',
  );

export const alertMock = () => Alert.alert as jest.Mock;

type AlertButton = {text: string; style?: string; onPress?: () => unknown};
/** Press the button labelled `text` on the most recent Alert.alert. */
export async function pressAlertButton(text: string) {
  const calls = alertMock().mock.calls;
  const buttons: AlertButton[] = calls[calls.length - 1][2] ?? [];
  const button = buttons.find(b => b.text === text);
  if (!button) {
    throw new Error(`No alert button "${text}"`);
  }
  await act(async () => {
    await button.onPress?.();
    await new Promise(resolve => setImmediate(resolve));
  });
}

export const openURL = () => Linking.openURL as unknown as jest.Mock;
