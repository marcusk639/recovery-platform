/**
 * Tree queries for the ElectionDetailScreen characterization suites. Pure
 * helpers over react-test-renderer; the mocks live in electionDetailHarness.
 */
import {StyleSheet} from 'react-native';
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

const flush = () => new Promise(resolve => setImmediate(resolve));

const isHost = (n: ReactTestInstance) => typeof n.type === 'string';

export const textOf = (n: ReactTestInstance) =>
  [n.props.children].flat(Infinity).join('');

/** Text of every host Text node, in render order. */
export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const hasText = (root: ReactTestInstance, label: string) =>
  texts(root).includes(label);

export const textNode = (root: ReactTestInstance, label: string) => {
  const [node] = root.findAll(n => n.type === 'Text' && textOf(n) === label);
  if (!node) {
    throw new Error(`No text "${label}"`);
  }
  return node;
};

/** Host nodes only, so a TouchableOpacity counts once, not twice. */
export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => isHost(n) && n.props.testID === id);

/** The nearest host pressable around the Text that reads exactly `label`. */
export function pressableFor(root: ReactTestInstance, label: string) {
  let node: ReactTestInstance | null = textNode(root, label);
  while (node && !(isHost(node) && node.props.onClick !== undefined)) {
    node = node.parent;
  }
  if (!node) {
    throw new Error(`No pressable around "${label}"`);
  }
  return node;
}

/** Presses the touchable with the testID, or the one wrapping the label. */
export async function press(root: ReactTestInstance, labelOrId: string) {
  const [byId] = byTestID(root, labelOrId);
  const target = byId ?? pressableFor(root, labelOrId);
  await act(async () => {
    target.props.onClick();
    await flush();
  });
}

/** Whether the host pressable reports itself disabled. */
export const isDisabled = (node: ReactTestInstance) =>
  node.props.accessibilityState?.disabled === true ||
  node.props['aria-disabled'] === true;

export const flat = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) || {};

export const spinners = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator');

/** Labels of the buttons on screen (Text inside a host pressable). */
export function buttonLabels(root: ReactTestInstance) {
  return root
    .findAll(n => isHost(n) && n.props.onClick !== undefined)
    .map(n => n.findAll(c => c.type === 'Text').map(textOf).join(' | '));
}

/** Renders a stand-alone element (e.g. the header badge) inside act. */
export function renderElement(element: React.ReactElement) {
  let tree: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree!;
}
