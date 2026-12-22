/**
 * The invite sheet's layout under RN 0.88 (Task 10).
 *
 * On the API 36 emulator the sheet showed only its title, peeking above the
 * navigation bar: the sheet has a maxHeight but no height, and its ScrollView
 * was `flex: 1` (flex-basis 0), which RN 0.88's Yoga sizes to nothing inside
 * a content-sized parent. Under Android edge-to-edge the sheet's bottom also
 * sits under the navigation bar unless it adds the bottom inset.
 */
import React from 'react';
import {Platform, ScrollView, StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

// The module object itself, so the spy reaches the sheet's import.
const safeArea = require('react-native-safe-area-context');
const INSETS = {top: 40, right: 0, bottom: 48, left: 0};

const originalOS = Platform.OS;
Platform.OS = 'android';
const InviteShareSheet = require('../InviteShareSheet').default;
afterAll(() => {
  Platform.OS = originalOS;
});

beforeEach(() => {
  jest.spyOn(safeArea, 'useSafeAreaInsets').mockReturnValue(INSETS);
});
afterEach(() => jest.restoreAllMocks());

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <InviteShareSheet
        visible
        onClose={jest.fn()}
        groupId="g1"
        groupName="Group"
      />,
    );
  });
  return tree!;
};

it('lets the body size to its content instead of flex-basis 0', async () => {
  const tree = await render();
  const body = StyleSheet.flatten(tree.root.findByType(ScrollView).props.style);

  expect(body.flex).toBeUndefined();
  expect(body.flexShrink).toBe(1);
});

it('pads the sheet above the Android navigation bar', async () => {
  const tree = await render();
  const sheet = tree.root.findByType(ScrollView).parent!;

  expect(
    StyleSheet.flatten(sheet.props.style).paddingBottom,
  ).toBeGreaterThanOrEqual(INSETS.bottom);
});
