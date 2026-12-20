import {
  act,
  alertCalls,
  back,
  completeCard,
  createGroup,
  fillMeeting,
  flush,
  hasText,
  isIDDisabled,
  lastProps,
  mockAuth,
  mockCallable,
  mockCreatePaymentMethod,
  mockHttpsCallable,
  mockNavigate,
  mockReplace,
  mockPriceCallable,
  next,
  referralCalls,
  render,
  resetState,
  setUp,
  submit,
  submitted,
  testIDs,
  texts,
  toStep2,
  toStep4,
  typeInto,
} from './createGroupHarness';

setUp();

const PROGRESS = [
  '1',
  'Group Basics',
  '2',
  'Meeting Schedule',
  '3',
  'Location',
  '4',
  'Payment',
];
// CreateGroupPaymentNotice (#387): the live full price and a 7-day trial for
// every user, or the trial alone when the price cannot be loaded.
const NOTICE =
  'A subscription of $24/year is required to create a new group. Your first 7 days are free, but payment information is needed to activate the subscription.';
const NOTICE_NO_PRICE =
  'A subscription is required to create a new group. Your first 7 days are free, but payment information is needed to activate the subscription.';

async function succeed(group = {id: 'g1', name: 'Serenity'}) {
  await act(async () => {
    await submitted().onSuccess(group);
    await flush();
  });
}

describe('CreateGroupScreen — step 4, payment', () => {
  it('shows the live price notice and the card form', async () => {
    const root = await render();
    await toStep4(root);
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Payment Information',
      NOTICE,
      'Back',
      'Create Group',
    ]);
    expect(mockHttpsCallable).toHaveBeenCalledWith('getGroupSubscriptionPrice');
    expect(testIDs(root)).toContain('create-group-payment-notice');
    const card = lastProps('CardForm');
    expect(card.testID).toBe('create-group-card-form');
    expect(card.style).toEqual({height: 200, marginBottom: 16});
    expect(card.cardStyle).toEqual({
      backgroundColor: '#F9F9F9',
      borderRadius: 8,
      textColor: '#212121',
    });
  });

  it('shows an admin of other groups the same full price, no discount', async () => {
    resetState({user: {id: 'user1', adminGroups: ['g0']}});
    const root = await render();
    await toStep4(root);
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Payment Information',
      NOTICE,
      'Back',
      'Create Group',
    ]);
    expect(texts(root).join(' ')).not.toMatch(/\$8|\$12|90 days|discount/i);
  });

  it.each([
    ['the price call fails', () => Promise.reject(new Error('offline'))],
    [
      'the price has an unexpected shape',
      () => Promise.resolve({data: {unitAmount: 0, currency: 'usd'}}),
    ],
    [
      'the price is not yearly',
      () =>
        Promise.resolve({
          data: {unitAmount: 2400, currency: 'usd', interval: 'month'},
        }),
    ],
  ])('states the trial without an amount when %s', async (_label, price) => {
    mockPriceCallable.mockImplementation(price);
    const root = await render();
    await toStep4(root);
    expect(hasText(root, NOTICE_NO_PRICE)).toBe(true);
    expect(texts(root).join(' ')).not.toMatch(/\$/);
  });

  it('enables Create Group only while the card is complete', async () => {
    const root = await render();
    await toStep4(root);
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
    await next(root);
    expect(mockCreatePaymentMethod).not.toHaveBeenCalled();
    expect(alertCalls()).toEqual([]);
    await completeCard();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(false);
    await completeCard(false);
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
  });

  // Back unmounts CardForm, so returning to step 4 shows a remounted, empty
  // card form. Create Group used to stay enabled from the old card; it now
  // waits for the new form to be completed.
  it('requires the card again after Back, since CardForm remounts empty', async () => {
    const root = await render();
    await toStep4(root);
    await completeCard();
    await back(root);
    expect(hasText(root, 'Group Location')).toBe(true);
    await next(root);
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
    await completeCard();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(false);
  });
});

describe('CreateGroupScreen — creation failures', () => {
  it('stops when nobody is signed in', async () => {
    const root = await render();
    await toStep4(root);
    mockAuth.currentUser = null;
    await submit(root);
    expect(alertCalls()).toEqual([
      ['Error', 'You must be logged in to create a group'],
    ]);
    expect(mockCreatePaymentMethod).not.toHaveBeenCalled();
    expect(createGroup).not.toHaveBeenCalled();
  });

  it('shows the Stripe error message', async () => {
    mockCreatePaymentMethod.mockResolvedValue({
      error: {message: 'Your card was declined.'},
    });
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(alertCalls()).toEqual([
      ['Payment Error', 'Your card was declined.'],
    ]);
    expect(createGroup).not.toHaveBeenCalled();
  });

  it('falls back when the Stripe error has no message', async () => {
    mockCreatePaymentMethod.mockResolvedValue({error: {}});
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(alertCalls()).toEqual([
      ['Payment Error', 'Failed to create payment method.'],
    ]);
    expect(createGroup).not.toHaveBeenCalled();
  });

  it('stops when Stripe returns no payment method', async () => {
    mockCreatePaymentMethod.mockResolvedValue({});
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(alertCalls()).toEqual([
      ['Payment Error', 'Payment method not created.'],
    ]);
    expect(createGroup).not.toHaveBeenCalled();
  });

  // A double tap used to create two payment methods, two groups and two
  // subscriptions: the store only reaches 'loading' once createGroup is
  // dispatched, after the payment method exists. The submit is now
  // single-flight from the first tap.
  it('submits once on a double tap', async () => {
    const pending: Array<(v: unknown) => void> = [];
    mockCreatePaymentMethod.mockImplementation(
      () => new Promise(resolve => pending.push(resolve)),
    );
    const root = await render();
    await toStep4(root);
    await completeCard();
    await next(root);
    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.forEach(resolve => resolve({paymentMethod: {id: 'pm_1'}}));
      await flush();
    });
    expect(createGroup).toHaveBeenCalledTimes(1);
  });
});

describe('CreateGroupScreen — after the group is created', () => {
  // replace, not navigate: the wizard leaves the stack, so a later
  // navigate('CreateGroup') opens a fresh wizard, not this locked one.
  it('opens the new group in place of the wizard', async () => {
    const root = await render();
    await toStep4(root);
    await submit(root);
    await succeed();
    expect(referralCalls()).toBe(0);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('GroupOverview', {
      groupId: 'g1',
      groupName: 'Serenity',
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('applies a referral code first, trimmed and upper-cased', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await typeInto(root, 'e.g. JOHN2024', '  abc12 ');
    await next(root);
    await submit(root);
    const order: string[] = [];
    mockCallable.mockImplementation(async () => {
      order.push('callable');
      return {data: {}};
    });
    mockReplace.mockImplementation(() => order.push('navigate'));
    await succeed();
    expect(mockHttpsCallable).toHaveBeenCalledWith('applyReferralCode');
    expect(mockCallable).toHaveBeenCalledWith({code: 'ABC12', groupId: 'g1'});
    expect(order).toEqual(['callable', 'navigate']);
  });

  it('skips a blank referral code', async () => {
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await typeInto(root, 'e.g. JOHN2024', '   ');
    await next(root);
    await submit(root);
    await succeed();
    expect(referralCalls()).toBe(0);
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });

  it('opens the group even when the referral code fails', async () => {
    mockCallable.mockRejectedValue(new Error('not-found'));
    const root = await render();
    await toStep2(root);
    await fillMeeting(root);
    await next(root);
    await typeInto(root, 'e.g. JOHN2024', 'abc');
    await next(root);
    await submit(root);
    await succeed();
    expect(referralCalls()).toBe(1);
    expect(mockCallable).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('GroupOverview', {
      groupId: 'g1',
      groupName: 'Serenity',
    });
    expect(alertCalls()).toEqual([]);
  });
});
