/**
 * scheduledGroupCreationCleanup: hourly, it finds create-group attempts left
 * pending for over an hour with no group, cancels the subscription and
 * deletes the customer recorded on them (tolerating ones already gone), and
 * deletes the reservation. It takes the attempt's lease first, so a user's
 * retry cannot reuse the subscription while it is being canceled.
 */
jest.mock('firebase-admin', () => require('./createGroupFakes').adminModule);
jest.mock('firebase-functions/v2/https', () => require('./createGroupFakes').httpsModule);
jest.mock('firebase-functions/v2/scheduler', () => require('./createGroupFakes').schedulerModule);
jest.mock('firebase-functions/logger', () => require('./createGroupFakes').loggerModule);
jest.mock('../utils/stripe', () => require('./createGroupFakes').stripeModule);
jest.mock('../utils/firebase', () => require('./createGroupFakes').firebaseModule);

import { createGroupWithSubscription } from '../callable/createGroupWithSubscription';
import { attemptGroupId } from '../utils/groupCreationAttempt';
import { cleanupAbandonedGroupCreations } from '../triggers/pubsub/scheduledGroupCreationCleanup';
import {
  ATTEMPT,
  UID,
  callAs,
  fakes,
  loggerModule,
  payload,
  resetFakes,
  stripeMock,
  subscription,
} from './createGroupFakes';

const HOUR = 3_600_000;
const missing = () => Object.assign(new Error('No such resource'), { code: 'resource_missing' });

/** A reservation last active (lease taken or renewed) `ageMs` ago. */
function seed(id: string, ageMs: number, fields: Record<string, unknown> = {}) {
  const at = Date.now() - ageMs;
  fakes.store[`groupCreationAttempts/${id}`] = {
    uid: UID,
    status: 'pending',
    leaseId: 'gone',
    createdAt: { toMillis: () => at },
    leaseAt: { toMillis: () => at },
    activeAt: { toMillis: () => at },
    customerId: `cus_${id}`,
    subscriptionId: `sub_${id}`,
    ...fields,
  };
}
const reservationOf = (id: string) => fakes.store[`groupCreationAttempts/${id}`];

beforeEach(() => {
  jest.resetAllMocks();
  resetFakes();
});

describe('scheduledGroupCreationCleanup', () => {
  it('cancels, deletes the customer and removes an attempt abandoned over an hour ago', async () => {
    seed('old', 2 * HOUR);
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_old', expect.anything());
    expect(stripeMock.customersDel).toHaveBeenCalledWith('cus_old', expect.anything());
    expect(reservationOf('old')).toBeUndefined();
  });

  it('leaves recent, completed and saved attempts alone', async () => {
    seed('recent', 10 * 60_000);
    seed('done', 2 * HOUR, { status: 'complete' });
    seed('saved', 2 * HOUR);
    fakes.store['groups/saved'] = { admins: [UID], stripeSubscriptionId: 'sub_saved' };
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
    expect(['recent', 'done', 'saved'].map((id) => reservationOf(id)?.leaseId)).toEqual([
      'gone',
      'gone',
      'gone',
    ]);
  });

  it('handles an attempt that recorded only a customer, or nothing', async () => {
    seed('cusOnly', 2 * HOUR, { subscriptionId: undefined });
    seed('bare', 2 * HOUR, { subscriptionId: undefined, customerId: undefined });
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(stripeMock.customersDel.mock.calls.map(([id]) => id)).toEqual(['cus_cusOnly']);
    expect(reservationOf('cusOnly')).toBeUndefined();
    expect(reservationOf('bare')).toBeUndefined();
  });

  it('tolerates a subscription already canceled and a customer already deleted', async () => {
    seed('gone', 2 * HOUR);
    stripeMock.subscriptionsRetrieve.mockResolvedValue(subscription('sub_gone', 'canceled'));
    stripeMock.customersDel.mockRejectedValue(missing());
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(reservationOf('gone')).toBeUndefined();
  });

  it('tolerates a subscription Stripe no longer has', async () => {
    seed('lost', 2 * HOUR);
    stripeMock.subscriptionsRetrieve.mockRejectedValue(missing());
    await cleanupAbandonedGroupCreations();
    expect(reservationOf('lost')).toBeUndefined();
  });

  it('keeps the attempt and logs an error with its IDs when Stripe cleanup fails', async () => {
    seed('stuck', 2 * HOUR);
    stripeMock.subscriptionsCancel.mockRejectedValue(new Error('stripe down'));
    await cleanupAbandonedGroupCreations();
    expect(reservationOf('stuck')).toMatchObject({
      status: 'cleaning',
      subscriptionId: 'sub_stuck',
    });
    expect(loggerModule.error).toHaveBeenCalledWith(
      expect.stringContaining('cleanup'),
      expect.objectContaining({ subscriptionId: 'sub_stuck', customerId: 'cus_stuck' }),
    );
  });

  it("holds the attempt's lease while cleaning up, so a retry cannot reuse the subscription", async () => {
    const id = attemptGroupId(UID, ATTEMPT);
    seed(id, 2 * HOUR);
    let retry: Promise<unknown> | undefined;
    stripeMock.subscriptionsCancel.mockImplementation(async () => {
      retry = callAs(createGroupWithSubscription, payload());
      await retry.catch(() => undefined);
      return {};
    });
    await cleanupAbandonedGroupCreations();
    await expect(retry).rejects.toMatchObject({ code: 'aborted' });
    expect(stripeMock.subscriptionsCreate).not.toHaveBeenCalled();
    expect(reservationOf(id)).toBeUndefined();
  });

  it('stops before each Stripe change once a retry has taken the attempt over', async () => {
    seed('taken', 2 * HOUR);
    stripeMock.subscriptionsRetrieve.mockImplementation(async (sub: string) => {
      // The job froze past its lease; a user retry took the attempt.
      Object.assign(reservationOf('taken'), {
        leaseId: 'user-retry',
        leaseAt: { toMillis: () => Date.now() },
        status: 'pending',
      });
      return subscription(sub);
    });
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
    expect(reservationOf('taken')).toMatchObject({ leaseId: 'user-retry' });
  });

  it('settles an attempt whose earlier cleanup died part-way', async () => {
    seed('half', 2 * HOUR, { status: 'cleaning' });
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_half', expect.anything());
    expect(reservationOf('half')).toBeUndefined();
  });

  it('waits an hour after a call that ended its lease early, not until the next run', async () => {
    seed('recentFailure', 60_000, { leaseAt: { toMillis: () => 0 } });
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(reservationOf('recentFailure')).toMatchObject({ status: 'pending' });
  });

  it('keeps a failed call’s reservation (lease ended at once) out of reach for an hour', async () => {
    fakes.failCommit = Object.assign(new Error('ABORTED'), { code: 10 });
    stripeMock.subscriptionsCancel.mockRejectedValue(new Error('stripe down'));
    await expect(callAs(createGroupWithSubscription, payload())).rejects.toBeDefined();
    stripeMock.subscriptionsCancel.mockReset();
    await cleanupAbandonedGroupCreations();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(reservationOf(attemptGroupId(UID, ATTEMPT))).toMatchObject({ subscriptionId: 'sub_1' });
  });
});

describe('createGroupWithSubscription after a cleanup died part-way', () => {
  it('starts over instead of reusing what the half-cleaned attempt recorded', async () => {
    const id = attemptGroupId(UID, ATTEMPT);
    seed(id, 2 * HOUR, { status: 'cleaning' });
    const result = await callAs(createGroupWithSubscription, payload());
    expect(stripeMock.subscriptionsRetrieve).not.toHaveBeenCalledWith(
      `sub_${id}`,
      expect.anything(),
    );
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(1);
    expect(result.subscriptionId).toBe('sub_1');
  });

  // Review probe: the resumed call must not drop the record of the old,
  // possibly live subscription when it fails before billing anything.
  it('keeps the record of the old subscription when it fails before billing (declined card)', async () => {
    const id = attemptGroupId(UID, ATTEMPT);
    seed(id, 2 * HOUR, { status: 'cleaning', customerId: 'cus_old', subscriptionId: 'sub_old' });
    stripeMock.customersCreate.mockRejectedValue(
      Object.assign(new Error('Your card was declined.'), {
        code: 'card_declined',
        type: 'StripeCardError',
      }),
    );
    await expect(callAs(createGroupWithSubscription, payload())).rejects.toBeDefined();
    expect(reservationOf(id)).toMatchObject({
      status: 'cleaning',
      customerId: 'cus_old',
      subscriptionId: 'sub_old',
    });
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
  });

  it('stays cleaning, so no other call reuses the old subscription, until it records its own', async () => {
    const id = attemptGroupId(UID, ATTEMPT);
    seed(id, 2 * HOUR, { status: 'cleaning' });
    const statuses: string[] = [];
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      statuses.push(reservationOf(id).status);
      return subscription('sub_1');
    });
    let reads = 0;
    fakes.onGet = (path) => {
      // Group reads: the claim, then the save (after recording sub_1).
      if (path === `groups/${id}` && ++reads === 2) statuses.push(reservationOf(id).status);
    };
    await callAs(createGroupWithSubscription, payload());
    expect(statuses).toEqual(['cleaning', 'pending']);
  });
});

describe('scheduledGroupCreationCleanup — cancel tolerance', () => {
  it('counts a subscription Stripe says is gone at cancel time as canceled', async () => {
    seed('vanished', 2 * HOUR);
    stripeMock.subscriptionsCancel.mockRejectedValue(missing());
    await cleanupAbandonedGroupCreations();
    expect(reservationOf('vanished')).toBeUndefined();
    expect(loggerModule.error).not.toHaveBeenCalled();
  });
});
