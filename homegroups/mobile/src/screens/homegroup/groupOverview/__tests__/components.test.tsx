import React from 'react';
import {StyleSheet, Text, TouchableOpacity} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {NavTile} from '../NavTile';
import {DonationsSetup} from '../DonationsSetup';
import type {HomeGroup} from '../../../../types';

jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

const mount = (element: React.ReactElement) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
};
const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id)[0];
// TouchableOpacity animates its host view's opacity from the style it is
// given, so read the style NavTile passes in rather than the host node's.
const tileOpacity = (root: ReactTestInstance) =>
  StyleSheet.flatten(root.findByType(TouchableOpacity).props.style)?.opacity;

describe('NavTile', () => {
  it('dims and disables together', () => {
    const onPress = jest.fn();
    const root = mount(
      <NavTile
        label="Donate"
        icon={{emoji: '💝'}}
        testID="tile"
        onPress={onPress}
        disabled
      />,
    );
    const tile = byTestID(root, 'tile');
    expect(tile.props.disabled).toBe(true);
    expect(tileOpacity(root)).toBe(0.5);
  });

  it('renders full opacity and fires onPress when enabled', () => {
    const onPress = jest.fn();
    const root = mount(
      <NavTile
        label="Members"
        icon={{emoji: '👥'}}
        testID="tile"
        onPress={onPress}
      />,
    );
    const tile = byTestID(root, 'tile');
    expect(tileOpacity(root)).not.toBe(0.5);
    act(() => tile.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws a vector icon on its tinted background', () => {
    const root = mount(
      <NavTile
        label="Moderation"
        icon={{name: 'shield-alert', color: '#FF9800', background: '#FFF3E0'}}
        testID="tile"
        onPress={jest.fn()}
      />,
    );
    const icon = root.findByType('Icon' as unknown as React.ElementType);
    expect(icon.props).toMatchObject({name: 'shield-alert', color: '#FF9800'});
    const circle = icon.parent!;
    expect(StyleSheet.flatten(circle.props.style).backgroundColor).toBe(
      '#FFF3E0',
    );
  });

  it('renders the icon badge and children slots', () => {
    const root = mount(
      <NavTile
        label="Chat"
        icon={{emoji: '💬'}}
        testID="tile"
        onPress={jest.fn()}
        iconBadge={<Text testID="badge">2</Text>}>
        <Text testID="below">Not available</Text>
      </NavTile>,
    );
    expect(byTestID(root, 'badge')).toBeDefined();
    expect(byTestID(root, 'below')).toBeDefined();
  });
});

describe('DonationsSetup', () => {
  const render = (group: Partial<HomeGroup>) => {
    const handlers = {
      onEditPaymentLinks: jest.fn(),
      onOpenStripeGuide: jest.fn(),
    };
    const root = mount(
      <DonationsSetup
        group={group as HomeGroup}
        stripeLoading={false}
        {...handlers}
      />,
    );
    return {root, ...handlers};
  };

  it('offers setup when there are no links and no Stripe account', () => {
    const {root, onEditPaymentLinks} = render({});
    act(() => byTestID(root, 'setup-donations-button').props.onPress());
    expect(onEditPaymentLinks).toHaveBeenCalled();
    expect(byTestID(root, 'group-admin-stripe-setup-button')).toBeUndefined();
  });

  it('prefers payment-link status over the Stripe button when both exist', () => {
    const {root} = render({
      stripeConnectAccountId: 'acct',
      paymentLinks: {cashApp: '$g'},
    });
    expect(byTestID(root, 'edit-payment-links-button')).toBeDefined();
    expect(byTestID(root, 'group-admin-stripe-setup-button')).toBeUndefined();
  });

  it('opens the Stripe guide for a connected account without links', () => {
    const {root, onOpenStripeGuide} = render({stripeConnectAccountId: 'acct'});
    act(() =>
      byTestID(root, 'group-admin-stripe-setup-button').props.onPress(),
    );
    expect(onOpenStripeGuide).toHaveBeenCalled();
  });
});
