import React from 'react';
import {Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import FeatureTooltip from '../FeatureTooltip';

const renderTooltip = async () => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <FeatureTooltip
        featureId="announcements_create"
        title="Premium Feature: Announcements"
        description="Included in your subscription!">
        <Text>child</Text>
      </FeatureTooltip>,
    );
  });
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  return tree;
};

const overlays = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll(
    node =>
      node.props.testID === 'feature-tooltip-announcements_create' &&
      typeof node.props.onPress === 'function',
  );

beforeEach(async () => {
  jest.useFakeTimers();
  await AsyncStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('FeatureTooltip', () => {
  it('shows an overlay with a testID per feature, so e2e flows can dismiss it', async () => {
    const tree = await renderTooltip();

    expect(overlays(tree).length).toBeGreaterThan(0);
  });

  it('dismisses and remembers the dismissal when the overlay is pressed', async () => {
    const tree = await renderTooltip();

    await act(async () => {
      overlays(tree)[0].props.onPress();
    });

    expect(overlays(tree)).toHaveLength(0);
    expect(
      await AsyncStorage.getItem('tooltip_dismissed_announcements_create'),
    ).toBe('true');
  });

  it('does not show once dismissed', async () => {
    await AsyncStorage.setItem(
      'tooltip_dismissed_announcements_create',
      'true',
    );

    const tree = await renderTooltip();

    expect(overlays(tree)).toHaveLength(0);
  });
});
