/**
 * The upgrade screen's checkout (the web /subscribe page) always charges the
 * group product's full default price, so the screen must show exactly that
 * price and never a multi-group discount.
 */
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, ReactTestRenderer} from 'react-test-renderer';
// Mocked in jest.setup.js; these tests only re-point httpsCallable.
import functions from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import SubscriptionUpgradeScreen from '../SubscriptionUpgradeScreen';
import {PRICE_ON_PAYMENT_PAGE} from '../upgradePricing';

const mockLogEvent = jest.fn();
jest.mock('@react-native-firebase/analytics', () => () => ({
  logEvent: mockLogEvent,
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({goBack: jest.fn()}),
  useRoute: () => ({params: {groupId: 'g1', groupName: 'Home Group'}}),
}));
jest.mock('../../../store', () => ({
  useAppSelector: () => ({uid: 'u1', email: 'u@test.com'}),
}));
jest.mock('../../../components/payments/SubscriptionWebView', () => () => null);

type Callable = (data: unknown) => Promise<{data: unknown}>;
const callables: Record<string, jest.Mock<ReturnType<Callable>>> = {};

function routeCallables(stubs: Record<string, Callable>) {
  for (const [name, stub] of Object.entries(stubs)) {
    callables[name] = jest.fn(stub);
  }
  (functions().httpsCallable as jest.Mock).mockImplementation(
    (name: string) =>
      callables[name] ?? jest.fn(() => Promise.resolve({data: {}})),
  );
}

const annual = (unitAmount: number) => () =>
  Promise.resolve({data: {unitAmount, currency: 'usd', interval: 'year'}});

const texts = (tree: ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));

async function render() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<SubscriptionUpgradeScreen />);
  });
  return tree;
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const name of Object.keys(callables)) {
    delete callables[name];
  }
});

describe('SubscriptionUpgradeScreen price', () => {
  it('shows the full price the checkout charges', async () => {
    routeCallables({getGroupSubscriptionPrice: annual(2400)});
    const tree = await render();

    expect(texts(tree)).toContain('$24');
    expect(texts(tree)).toContain('Upgrade Now — $24/year');
    expect(callables.getGroupSubscriptionPrice).toHaveBeenCalledTimes(1);
  });

  it('never quotes a multi-group discount the checkout would not apply', async () => {
    routeCallables({
      getGroupSubscriptionPrice: annual(2400),
      getMultiGroupPricing: () =>
        Promise.resolve({
          data: {
            fullPriceUsd: 24,
            additionalPriceUsd: 8,
            existingActiveGroupCount: 1,
            isFirstGroup: false,
            recommendedPriceUsd: 8,
            additionalPriceId: 'price_additional',
          },
        }),
    });
    const tree = await render();

    expect(functions().httpsCallable).not.toHaveBeenCalledWith(
      'getMultiGroupPricing',
    );
    expect(
      tree.root.findAll(n => n.props.testID === 'multi-group-discount-banner'),
    ).toHaveLength(0);
    expect(texts(tree).join(' ')).not.toMatch(/\$8\b/);
    expect(texts(tree)).toContain('Upgrade Now — $24/year');
  });

  it('shows a loader until the price arrives', async () => {
    let resolve!: (value: {data: unknown}) => void;
    routeCallables({
      getGroupSubscriptionPrice: () => new Promise(r => (resolve = r)),
    });
    const tree = await render();
    expect(
      tree.root.findAll(n => n.props.testID === 'pricing-loader').length,
    ).toBeGreaterThan(0);

    await act(async () => {
      resolve({data: {unitAmount: 1250, currency: 'usd', interval: 'year'}});
    });
    expect(
      tree.root.findAll(n => n.props.testID === 'pricing-loader'),
    ).toHaveLength(0);
    expect(texts(tree)).toContain('Upgrade Now — $12.50/year');
  });

  it('shows no amount and logs a warning when the price fails to load', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    routeCallables({
      getGroupSubscriptionPrice: () => Promise.reject(new Error('offline')),
    });
    const tree = await render();

    expect(texts(tree)).toContain('Upgrade Now');
    expect(texts(tree)).toContain(PRICE_ON_PAYMENT_PAGE);
    expect(texts(tree).join(' ')).not.toMatch(/\$/);
    expect(warn).toHaveBeenCalled();
  });

  it('shows no amount for a malformed price response', async () => {
    routeCallables({
      getGroupSubscriptionPrice: () =>
        Promise.resolve({data: {amount: 2400, currency: 'usd'}}),
    });
    const tree = await render();

    expect(texts(tree).join(' ')).not.toMatch(/undefined|NaN|\$/);
    expect(texts(tree)).toContain('Upgrade Now');
  });

  it('reports the charged price to analytics', async () => {
    routeCallables({getGroupSubscriptionPrice: annual(2400)});
    const tree = await render();

    const button = tree.root.find(n => n.props.testID === 'upgrade-now-button');
    await act(async () => {
      button.props.onPress();
    });
    expect(mockLogEvent).toHaveBeenCalledWith('subscription_attempt', {
      price_usd: 24,
      billing_period: 'annual',
    });
  });
});
