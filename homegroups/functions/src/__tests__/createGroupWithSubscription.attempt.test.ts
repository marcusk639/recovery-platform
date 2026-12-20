/**
 * createGroupWithSubscription replay safety: a client attemptId makes the
 * callable idempotent per user attempt, so a retry after a timeout, a second
 * request from the same wizard, or a concurrent duplicate returns the first
 * group instead of creating a second group and subscription. Calls without
 * an attemptId (older app builds) keep the old per-request behavior.
 * Reservation leases are covered in *.reservation.test.ts.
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
  payload,
  resetFakes,
  stripeMock,
  subscription,
} from './createGroupFakes';

const call = (data: Record<string, unknown>, uid?: string) =>
  callAs(createGroupWithSubscription, data, uid);
const RESERVATION = `groupCreationAttempts/${attemptGroupId(UID, ATTEMPT)}`;

/** Makes the in-flight attempt's lease look abandoned, so a call resumes it. */
const expireLease = () => {
  fakes.store[RESERVATION].leaseAt = { toMillis: () => 0 };
};

beforeEach(() => {
  jest.resetAllMocks();
  resetFakes();
});

describe('createGroupWithSubscription — with an attemptId', () => {
  it('returns the first group on a replay instead of creating a second', async () => {
    const first = await call(payload());
    const second = await call(payload({ paymentMethodId: 'pm_2' }));

    expect(second.groupId).toBe(first.groupId);
    expect(second.subscriptionId).toBe('sub_1');
    expect(second.group.stripeSubscriptionId).toBe('sub_1');
    expect(second.replayed).toBe(true);
    expect(stripeMock.customersCreate).toHaveBeenCalledTimes(1);
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(1);
    expect(fakes.groupCreates).toEqual([first.groupId]);
  });

  it("scopes the attempt to the caller, so another user's same ID creates their own group", async () => {
    const mine = await call(payload());
    const theirs = await call(payload(), 'user-2');
    expect(theirs.groupId).not.toBe(mine.groupId);
    expect(theirs.replayed).toBeUndefined();
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(2);
  });

  it("keys Stripe on the attempt's group and the payment method", async () => {
    const { groupId } = await call(payload());
    expect(stripeMock.customersCreate.mock.calls[0][1]).toMatchObject({
      idempotencyKey: `grp-${groupId}-pm_1-customer`,
    });
    expect(stripeMock.subscriptionsCreate.mock.calls[0][1]).toMatchObject({
      idempotencyKey: `grp-${groupId}-pm_1-subscription`,
    });
  });

  it('lets a retry with a new card proceed after the first attempt failed', async () => {
    stripeMock.subscriptionsCreate.mockRejectedValueOnce(new Error('card_declined'));
    await expect(call(payload())).rejects.toMatchObject({ code: 'internal' });

    const retry = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(retry.replayed).toBeUndefined();
    expect(retry.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCreate.mock.calls[1][1].idempotencyKey).toBe(
      `grp-${retry.groupId}-pm_2-subscription`,
    );
  });

  it('cancels its own subscription and returns the winner when a call that took over its lease commits first', async () => {
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      // This call stalls past its lease; a retry takes over and commits.
      expireLease();
      await call(payload({ paymentMethodId: 'pm_2' }));
      return subscription('sub_mine');
    });
    stripeMock.subscriptionsCreate.mockResolvedValueOnce(subscription('sub_winner'));

    const result = await call(payload());
    expect(result.subscriptionId).toBe('sub_winner');
    expect(result.replayed).toBe(true);
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledTimes(1);
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_mine', expect.anything());
    expect(groupPaths()).toHaveLength(1);
  });

  it('does not cancel the subscription it shares with the winner (same Stripe key)', async () => {
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      expireLease();
      await call(payload());
      return subscription('sub_1');
    });

    const result = await call(payload());
    expect(result.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
  });

  it('refuses an existing attempt group the caller is no longer an admin of', async () => {
    const { groupId } = await call(payload());
    fakes.store[`groups/${groupId}`].admins = ['someone-else'];
    jest.clearAllMocks();
    await expect(call(payload())).rejects.toMatchObject({
      code: 'already-exists',
    });
    expect(stripeMock.customersCreate).not.toHaveBeenCalled();
  });

  it.each([['short'], [123], ['has spaces in it'], ['x'.repeat(65)]])(
    'rejects a malformed attemptId (%p) before touching Stripe',
    async (attemptId) => {
      await expect(call(payload({ attemptId }))).rejects.toMatchObject({
        code: 'invalid-argument',
      });
      expect(stripeMock.customersCreate).not.toHaveBeenCalled();
    },
  );
});

describe('createGroupWithSubscription — without an attemptId (older apps)', () => {
  it.each([[undefined], [null]])(
    'keeps per-request behavior when attemptId is %p',
    async (attemptId) => {
      const first = await call(payload({ attemptId }));
      const second = await call(payload({ attemptId }));
      expect(second.groupId).not.toBe(first.groupId);
      expect(stripeMock.customersCreate.mock.calls[0][1]).toMatchObject({
        idempotencyKey: `grp-${first.groupId}-customer`,
      });
      expect(fakes.groupSets).toEqual([first.groupId, second.groupId]);
      expect(fakes.groupCreates).toEqual([]);
      const reservations = Object.keys(fakes.store).filter((p) =>
        p.startsWith('groupCreationAttempts/'),
      );
      expect(reservations).toEqual([]);
    },
  );
});
