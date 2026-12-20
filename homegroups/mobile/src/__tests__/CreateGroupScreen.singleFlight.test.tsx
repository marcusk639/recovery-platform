import {ActivityIndicator} from 'react-native';
import {
  act,
  alertCalls,
  completeCard,
  createGroup,
  flush,
  isIDDisabled,
  mockCreatePaymentMethod,
  mockDispatch,
  next,
  render,
  setUp,
  submit,
  submitted,
  toStep4,
  unmountAll,
} from './createGroupHarness';

setUp();

const GROUP = {id: 'g1', name: 'Serenity'};

/**
 * Makes dispatch return the thunk's promise, as the real store does, and
 * settles it the way the createGroup thunk would: on success it calls
 * onSuccess (not awaited) and fulfils; on failure it resolves to a rejected
 * action (the promise itself never rejects).
 */
function holdCreate() {
  const pending: Array<(action: unknown) => void> = [];
  mockDispatch.mockImplementation(
    () => new Promise(resolve => pending.push(resolve)),
  );
  const settle = async (outcome: 'fulfilled' | 'rejected') =>
    act(async () => {
      if (outcome === 'fulfilled') {
        submitted().onSuccess(GROUP);
      }
      pending.shift()!({type: `groups/create/${outcome}`});
      await flush();
    });
  return {
    succeed: () => settle('fulfilled'),
    fail: () => settle('rejected'),
  };
}

const attemptIds = () =>
  (createGroup as unknown as jest.Mock).mock.calls.map(
    ([arg]) => arg.attemptId,
  );

describe('CreateGroupScreen — single-flight submit', () => {
  it('locks Create Group and shows the spinner from the first tap, before the payment method exists', async () => {
    mockCreatePaymentMethod.mockImplementation(() => new Promise(() => {}));
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
    expect(isIDDisabled(root, 'create-group-back-button')).toBe(true);
    expect(root.findAllByType(ActivityIndicator)).toHaveLength(1);
  });

  it('blocks a second tap while createGroup is in flight', async () => {
    holdCreate();
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(createGroup).toHaveBeenCalledTimes(1);
    await next(root);
    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
    expect(createGroup).toHaveBeenCalledTimes(1);
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
  });

  it('stays locked after the group is created', async () => {
    const thunk = holdCreate();
    const root = await render();
    await toStep4(root);
    await submit(root);
    await thunk.succeed();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(true);
    expect(root.findAllByType(ActivityIndicator)).toEqual([]);
    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(1);
    expect(createGroup).toHaveBeenCalledTimes(1);
  });
});

describe('CreateGroupScreen — retry after a failure', () => {
  it('releases the lock after a Stripe payment-method error', async () => {
    mockCreatePaymentMethod.mockResolvedValueOnce({
      error: {message: 'Your card was declined.'},
    });
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(alertCalls()).toEqual([
      ['Payment Error', 'Your card was declined.'],
    ]);
    expect(createGroup).not.toHaveBeenCalled();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(false);

    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(2);
    expect(createGroup).toHaveBeenCalledTimes(1);
  });

  it('releases the lock when createPaymentMethod throws', async () => {
    mockCreatePaymentMethod.mockRejectedValueOnce(new Error('native crash'));
    const root = await render();
    await toStep4(root);
    await submit(root);
    expect(alertCalls()).toEqual([
      ['Payment Error', 'Failed to create payment method.'],
    ]);
    await next(root);
    expect(createGroup).toHaveBeenCalledTimes(1);
  });

  it('releases the lock when createGroup is rejected, and the retry reuses the attempt ID', async () => {
    const thunk = holdCreate();
    const root = await render();
    await toStep4(root);
    await submit(root);
    await thunk.fail();
    expect(isIDDisabled(root, 'create-group-next-button')).toBe(false);
    expect(root.findAllByType(ActivityIndicator)).toEqual([]);

    await next(root);
    expect(mockCreatePaymentMethod).toHaveBeenCalledTimes(2);
    expect(createGroup).toHaveBeenCalledTimes(2);
    // The same ID lets the server return the group a timed-out first call
    // may already have created, instead of creating a second one.
    const [first, second] = attemptIds();
    expect(first).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(second).toBe(first);
  });

  it('gives a new wizard a new attempt ID', async () => {
    const first = await render();
    await toStep4(first);
    await submit(first);
    unmountAll();
    const second = await render();
    await toStep4(second);
    await completeCard();
    await next(second);
    const ids = attemptIds();
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  });
});
