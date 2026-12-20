/**
 * createGroupWithSubscription reservations: before any Stripe call, an
 * attempt reserves groupCreationAttempts/{groupId} with a lease. A second
 * call for the same attempt waits (aborted) while the lease is live, and
 * resumes once it is stale, reusing the Stripe objects the first call
 * recorded. A lost race never reports success with a live duplicate.
 */
jest.mock('firebase-admin', () => require('./createGroupFakes').adminModule);
jest.mock('firebase-functions/v2/https', () => require('./createGroupFakes').httpsModule);
jest.mock('firebase-functions/logger', () => require('./createGroupFakes').loggerModule);
jest.mock('../utils/stripe', () => require('./createGroupFakes').stripeModule);
jest.mock('../utils/firebase', () => require('./createGroupFakes').firebaseModule);

import { createGroupWithSubscription } from '../callable/createGroupWithSubscription';
import { attemptGroupId } from '../utils/groupCreationAttempt';
import {
  ATTEMPT,
  UID,
  callAs,
  fakes,
  groupPaths,
  loggerModule,
  payload,
  resetFakes,
  stripeMock,
  subscription,
} from './createGroupFakes';

const call = (data: Record<string, unknown> = payload()) =>
  callAs(createGroupWithSubscription, data);
const GROUP_ID = attemptGroupId(UID, ATTEMPT);
const RESERVATION = `groupCreationAttempts/${GROUP_ID}`;
const reservation = () => fakes.store[RESERVATION];

/** A reservation another call left behind, `ageMs` after its lease began. */
function leftBehind(ageMs: number, recorded: Record<string, unknown> = {}) {
  fakes.store[RESERVATION] = {
    uid: UID,
    status: 'pending',
    leaseId: 'other-call',
    createdAt: { toMillis: () => Date.now() - ageMs },
    leaseAt: { toMillis: () => Date.now() - ageMs },
    ...recorded,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  resetFakes();
});

describe('createGroupWithSubscription — reservation lease', () => {
  it('records the customer and subscription on the reservation as Stripe returns them', async () => {
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      expect(reservation()).toMatchObject({
        uid: UID,
        status: 'pending',
        customerId: 'cus_1',
      });
      return subscription('sub_1');
    });
    await call();
    expect(reservation()).toMatchObject({
      status: 'complete',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
    });
    // A completed reservation expires after 30 days (TTL on expireAt).
    const days = (reservation().expireAt.toMillis() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
  });

  it('refuses a second call while the first holds a live lease, without touching Stripe', async () => {
    leftBehind(30_000);
    await expect(call()).rejects.toMatchObject({
      code: 'aborted',
      message: expect.stringMatching(/still being created/i),
    });
    expect(stripeMock.customersCreate).not.toHaveBeenCalled();
    expect(stripeMock.subscriptionsCreate).not.toHaveBeenCalled();
    expect(groupPaths()).toEqual([]);
  });

  it('resumes a stale lease and saves the group with the subscription it recorded', async () => {
    leftBehind(10 * 60_000, { customerId: 'cus_old', subscriptionId: 'sub_old' });
    stripeMock.subscriptionsRetrieve.mockResolvedValueOnce({
      ...subscription('sub_old'),
      customer: 'cus_old',
    });

    const result = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(stripeMock.subscriptionsRetrieve).toHaveBeenCalledWith('sub_old', expect.anything());
    expect(stripeMock.customersCreate).not.toHaveBeenCalled();
    expect(stripeMock.subscriptionsCreate).not.toHaveBeenCalled();
    expect(result.subscriptionId).toBe('sub_old');
    expect(fakes.store[`groups/${GROUP_ID}`]).toMatchObject({
      stripeCustomerId: 'cus_old',
      stripeSubscriptionId: 'sub_old',
      stripeSubscriptionItemId: 'si_sub_old',
    });
  });

  it('starts over when the recorded subscription is no longer live', async () => {
    leftBehind(10 * 60_000, { customerId: 'cus_old', subscriptionId: 'sub_old' });
    stripeMock.subscriptionsRetrieve.mockResolvedValueOnce(subscription('sub_old', 'canceled'));
    const result = await call();
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(1);
    expect(result.subscriptionId).toBe('sub_1');
  });

  it('starts over and deletes the orphan customer when only a customer was recorded', async () => {
    leftBehind(10 * 60_000, { customerId: 'cus_old' });
    const result = await call();
    expect(result.subscriptionId).toBe('sub_1');
    expect(stripeMock.customersDel).toHaveBeenCalledWith('cus_old', expect.anything());
  });

  // The recorded customer may carry a live, unrecorded subscription: its
  // record must outlive every failed attempt to delete it.
  it('keeps recording the old customer, and stops retryably, when deleting it fails', async () => {
    leftBehind(10 * 60_000, { customerId: 'cus_old' });
    stripeMock.customersCreate.mockResolvedValueOnce({ id: 'cus_new' });
    stripeMock.customersDel.mockImplementation(async (id: string) => {
      if (id === 'cus_old') throw new Error('stripe down');
      return { deleted: true };
    });
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(reservation()).toMatchObject({ customerId: 'cus_old' });
    expect(stripeMock.subscriptionsCreate).not.toHaveBeenCalled();
    // Its own new customer has no subscription and is not recorded: removed.
    expect(stripeMock.customersDel).toHaveBeenCalledWith('cus_new', expect.anything());
    // The lease ended, so the next retry can try again at once.
    expect(reservation().leaseAt.toMillis()).toBeLessThanOrEqual(Date.now() - 180_000);
  });

  it('resumes a stale completed reservation whose group is gone as pending, without its expiry', async () => {
    leftBehind(10 * 60_000, {
      status: 'complete',
      expireAt: { toMillis: () => Date.now() + 1_000 },
      subscriptionId: 'sub_old',
    });
    stripeMock.subscriptionsRetrieve.mockResolvedValueOnce(subscription('sub_old', 'canceled'));
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      expect(reservation().status).toBe('pending');
      expect(reservation().expireAt).toBeUndefined();
      return subscription('sub_1');
    });
    await call();
  });

  it('releases the reservation when the attempt fails before a subscription exists', async () => {
    stripeMock.customersCreate.mockRejectedValueOnce(
      Object.assign(new Error('Your card was declined.'), {
        type: 'StripeCardError',
      }),
    );
    await expect(call()).rejects.toBeDefined();
    expect(reservation()).toBeUndefined();

    const retry = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(retry.subscriptionId).toBe('sub_1');
  });

  it('cancels the subscription and releases the reservation when the group write fails', async () => {
    fakes.failCommit = Object.assign(new Error('ABORTED'), { code: 10 });
    await expect(call()).rejects.toMatchObject({ code: 'internal' });
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_1', expect.anything());
    expect(reservation()).toBeUndefined();
    expect(groupPaths()).toEqual([]);
  });

  it('neither cancels nor frees the attempt when the commit outcome is unknown', async () => {
    fakes.failCommit = Object.assign(new Error('DEADLINE_EXCEEDED'), { code: 4 });
    let groupReads = 0;
    fakes.onGet = (path) => {
      // Reads: the claim, the commit transaction, then the read-back.
      if (path === `groups/${GROUP_ID}` && ++groupReads === 3) {
        throw Object.assign(new Error('UNAVAILABLE'), { code: 14 });
      }
    };
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(reservation()).toMatchObject({ status: 'pending', subscriptionId: 'sub_1' });

    fakes.onGet = () => undefined;
    const retry = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(retry.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(1);
  });

  it('keeps the reservation and its subscription when that cancel fails, so a later retry reuses it', async () => {
    fakes.failCommit = Object.assign(new Error('ABORTED'), { code: 10 });
    stripeMock.subscriptionsCancel.mockRejectedValue(new Error('stripe down'));
    await expect(call()).rejects.toMatchObject({ code: 'internal' });
    expect(reservation()).toMatchObject({
      status: 'pending',
      subscriptionId: 'sub_1',
    });
    expect(loggerModule.error).toHaveBeenCalledWith(
      expect.stringContaining('Could not cancel'),
      expect.objectContaining({ subscriptionId: 'sub_1' }),
    );

    const retry = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(retry.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(1);
  });
});

describe('createGroupWithSubscription — losing a race to a resumed lease', () => {
  /** This call stalls in Stripe; a resumed call commits the group first. */
  function loseRace() {
    stripeMock.customersCreate
      .mockResolvedValueOnce({ id: 'cus_mine' })
      .mockResolvedValueOnce({ id: 'cus_winner' });
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      reservation().leaseAt = { toMillis: () => 0 };
      await call(payload({ paymentMethodId: 'pm_2' }));
      return { ...subscription('sub_mine'), customer: 'cus_mine' };
    });
    stripeMock.subscriptionsCreate.mockResolvedValueOnce({
      ...subscription('sub_winner'),
      customer: 'cus_winner',
    });
  }

  it('retries the cancel of its duplicate subscription and deletes its customer', async () => {
    loseRace();
    stripeMock.subscriptionsCancel
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({});
    const result = await call();
    expect(result.subscriptionId).toBe('sub_winner');
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledTimes(2);
    expect(stripeMock.customersDel).toHaveBeenCalledWith('cus_mine', expect.anything());
    expect(reservation()).toMatchObject({ subscriptionId: 'sub_winner' });
  });

  it('fails loudly, never reporting success, when the duplicate cannot be canceled', async () => {
    loseRace();
    stripeMock.subscriptionsCancel.mockRejectedValue(new Error('stripe down'));
    await expect(call()).rejects.toMatchObject({ code: 'internal' });
    expect(loggerModule.error).toHaveBeenCalledWith(
      expect.stringContaining('Could not cancel'),
      expect.objectContaining({ subscriptionId: 'sub_mine' }),
    );
    expect(groupPaths()).toHaveLength(1);
  });
});
