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
  next,
  render,
  resetState,
  setUp,
  submit,
  submitted,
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
const STANDARD =
  'A subscription is required to create a new group. Your first 7 days are free, but payment information is needed to activate the subscription.';
const DISCOUNT =
  'Multi-group discount applied! As an existing group admin, your additional group is just $8/year instead of $12/year.';
const DISCOUNT_TRIAL =
  'Your first 90 days are free. A payment method is needed to activate after the trial.';

async function succeed(group = {id: 'g1', name: 'Serenity'}) {
  await act(async () => {
    await submitted().onSuccess(group);
    await flush();
  });
}

describe('CreateGroupScreen — step 4, payment', () => {
  it('shows the standard terms and the card form', async () => {
    const root = await render();
    await toStep4(root);
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Payment Information',
      STANDARD,
      'Back',
      'Create Group',
    ]);
    const card = lastProps('CardForm');
    expect(card.testID).toBe('create-group-card-form');
    expect(card.style).toEqual({height: 200, marginBottom: 16});
    expect(card.cardStyle).toEqual({
      backgroundColor: '#F9F9F9',
      borderRadius: 8,
      textColor: '#212121',
    });
  });

  it('offers the multi-group discount to an admin of other groups', async () => {
    resetState({user: {id: 'user1', adminGroups: ['g0']}});
    const root = await render();
    await toStep4(root);
    expect(texts(root)).toEqual([
      ...PROGRESS,
      'Payment Information',
      DISCOUNT,
      DISCOUNT_TRIAL,
      'Back',
      'Create Group',
    ]);
    const price = root.findAll(
      n => n.type === 'Text' && n.props.children === '$8/year',
    );
    expect(price).toHaveLength(1);
  });

  it.each([
    ['no admin groups', {id: 'user1', adminGroups: []}],
    ['admin groups that are not a list', {id: 'user1', adminGroups: 'g0'}],
    ['no user', null],
  ])('shows the standard terms with %s', async (_label, user) => {
    resetState({user});
    const root = await render();
    await toStep4(root);
    expect(hasText(root, STANDARD)).toBe(true);
    expect(hasText(root, DISCOUNT)).toBe(false);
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

  // Bug kept: Back unmounts CardForm, but the wizard keeps the last
  // cardDetails. Returning to step 4 shows a remounted, probably empty card
  // form with Create Group already enabled. Pinned as current behavior.
  it('BUG (pinned): returning to step 4 keeps card complete though CardForm remounted empty', async () => {
    const root = await render();
    await toStep4(root);
    await completeCard();
    await back(root);
    expect(hasText(root, 'Group Location')).toBe(true);
    await next(root);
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

  // Bug kept: nothing blocks a second press while the payment method is
  // being created, so a double tap creates two payment methods and groups.
  it('submits twice on a double tap', async () => {
    const pending: Array<(v: unknown) => void> = [];
    mockCreatePaymentMethod.mockImplementation(
      () => new Promise(resolve => pending.push(resolve)),
    );
    const root = await render();
    await toStep4(root);
    await completeCard();
    await next(root);
    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(2);
    await act(async () => {
      pending.forEach(resolve => resolve({paymentMethod: {id: 'pm_1'}}));
      await flush();
    });
    expect(createGroup).toHaveBeenCalledTimes(2);
  });
});

describe('CreateGroupScreen — after the group is created', () => {
  it('opens the new group', async () => {
    const root = await render();
    await toStep4(root);
    await submit(root);
    await succeed();
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('GroupOverview', {
      groupId: 'g1',
      groupName: 'Serenity',
    });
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
    mockNavigate.mockImplementation(() => order.push('navigate'));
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
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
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
    expect(mockCallable).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('GroupOverview', {
      groupId: 'g1',
      groupName: 'Serenity',
    });
    expect(alertCalls()).toEqual([]);
  });
});
