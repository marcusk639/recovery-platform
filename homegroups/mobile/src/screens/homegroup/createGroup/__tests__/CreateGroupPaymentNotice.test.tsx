/**
 * createGroupWithSubscription always charges the group product's full default
 * price with a 7-day trial, for every user. The create-group payment step must
 * say exactly that: no multi-group discount, no 90-day trial and no separate
 * payment page (the card is taken in the app).
 */
import React from 'react';
import {Text} from 'react-native';
import renderer, {act, ReactTestRenderer} from 'react-test-renderer';
// Mocked in jest.setup.js; these tests only re-point httpsCallable.
import functions from '@react-native-firebase/functions';
import CreateGroupPaymentNotice from '../CreateGroupPaymentNotice';

function priceResponse(response: () => Promise<{data: unknown}>) {
  (functions().httpsCallable as jest.Mock).mockImplementation((name: string) =>
    name === 'getGroupSubscriptionPrice'
      ? jest.fn(response)
      : jest.fn(() => Promise.resolve({data: {}})),
  );
}

async function renderedText() {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<CreateGroupPaymentNotice />);
  });
  return tree.root
    .findAllByType(Text)
    .map(t => [t.props.children].flat().join(''))
    .join(' ');
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CreateGroupPaymentNotice', () => {
  it('states the live full price and the 7-day trial', async () => {
    priceResponse(() =>
      Promise.resolve({
        data: {unitAmount: 2400, currency: 'usd', interval: 'year'},
      }),
    );
    const text = await renderedText();

    expect(text).toContain('$24/year');
    expect(text).toContain('first 7 days are free');
  });

  it('states the trial without an amount when the price is unavailable', async () => {
    priceResponse(() => Promise.reject(new Error('offline')));
    const text = await renderedText();

    expect(text).toContain('A subscription is required to create a new group.');
    expect(text).toContain('first 7 days are free');
    expect(text).not.toMatch(/\$/);
  });

  it('never promises a discount, a 90-day trial or a payment page', async () => {
    priceResponse(() =>
      Promise.resolve({
        data: {unitAmount: 2400, currency: 'usd', interval: 'year'},
      }),
    );
    const text = await renderedText();

    expect(text).not.toMatch(/discount|90 days|payment page/i);
  });
});
