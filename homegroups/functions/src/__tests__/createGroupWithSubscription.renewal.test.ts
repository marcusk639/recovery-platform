/**
 * createGroupWithSubscription: every Stripe cancel or delete on an attempt
 * renews the lease first and, if the attempt was taken over, yields to the
 * call that took it instead (renew-then-mutate). Also: Stripe objects that
 * are already gone count as cleaned up; an SDK-retried save transaction
 * cannot duplicate meetings or report the caller's own group as replayed;
 * an errored lease check ends the lease; and the meetings array is capped.
 */
jest.mock('firebase-admin', () => require('./createGroupFakes').adminModule);
jest.mock('firebase-functions/v2/https', () => require('./createGroupFakes').httpsModule);
jest.mock('firebase-functions/logger', () => require('./createGroupFakes').loggerModule);
jest.mock('../utils/stripe', () => require('./createGroupFakes').stripeModule);
jest.mock('../utils/firebase', () => require('./createGroupFakes').firebaseModule);

import { createGroupWithSubscription } from '../callable/createGroupWithSubscription';
import { LEASE_MS, attemptGroupId } from '../utils/groupCreationAttempt';
import {
  ATTEMPT,
  MEETING,
  UID,
  callAs,
  fakes,
  loggerModule,
  payload,
  resetFakes,
  stripeMock,
  subscription,
} from './createGroupFakes';

const call = (data: Record<string, unknown> = payload()) =>
  callAs(createGroupWithSubscription, data);
const GROUP_ID = attemptGroupId(UID, ATTEMPT);
const GROUP = `groups/${GROUP_ID}`;
const RESERVATION = `groupCreationAttempts/${GROUP_ID}`;
const reservation = () => fakes.store[RESERVATION];
const missing = () => Object.assign(new Error('No such resource'), { code: 'resource_missing' });
const errorLogs = (text: string) =>
  loggerModule.error.mock.calls.filter(([message]) => String(message).includes(text));
const count = (prefix: string) =>
  Object.keys(fakes.store).filter((p) => p.startsWith(prefix)).length;

beforeEach(() => {
  jest.resetAllMocks();
  resetFakes();
});

describe('createGroupWithSubscription — renew the lease before any Stripe cancel or delete', () => {
  it('a call whose save failed does not cancel the subscription a resumed call reused and saved (review repro)', async () => {
    fakes.failCommit = Object.assign(new Error('ABORTED'), { code: 10 });
    let groupReads = 0;
    let resumed: any;
    fakes.afterGet = async (path) => {
      // Group reads: A's claim, A's save, A's read-back (no group yet). After
      // that read-back, A stalls past its lease and the user's retry B
      // resumes, reuses the recorded subscription and saves the group.
      if (path === GROUP && ++groupReads === 3 && !resumed) {
        reservation().leaseAt = { toMillis: () => 0 };
        resumed = await call(payload({ paymentMethodId: 'pm_2' }));
      }
    };

    const stale = await call().catch((error) => error);
    expect(resumed).toMatchObject({ success: true, subscriptionId: 'sub_1' });
    expect(fakes.store[GROUP].stripeSubscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
    expect(stale).toMatchObject({ success: true, replayed: true, subscriptionId: 'sub_1' });
  });

  it('a call whose subscription request failed does not delete a customer it no longer holds', async () => {
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      // Taken over meanwhile, by a call that recorded this same customer.
      Object.assign(reservation(), { leaseId: 'other', leaseAt: { toMillis: () => Date.now() } });
      throw new Error('socket hang up');
    });
    await expect(call()).rejects.toMatchObject({ code: 'aborted' });
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
  });
});

describe('createGroupWithSubscription — Stripe objects already gone count as cleaned up', () => {
  /** The group is saved by another call just before this one's save. */
  function loseToSavedGroup() {
    let reads = 0;
    fakes.onGet = (path) => {
      if (path === GROUP && ++reads === 2) {
        fakes.store[GROUP] = {
          admins: [UID],
          stripeSubscriptionId: 'sub_w',
          stripeCustomerId: 'cus_w',
        };
        Object.assign(reservation(), {
          leaseId: 'other',
          subscriptionId: 'sub_w',
          customerId: 'cus_w',
        });
      }
    };
  }

  it.each([
    ['is missing', () => stripeMock.subscriptionsCancel.mockRejectedValue(missing())],
    [
      'is already canceled',
      () => {
        stripeMock.subscriptionsCancel.mockRejectedValue(new Error('already canceled'));
        stripeMock.subscriptionsRetrieve.mockImplementation(async (id: string) =>
          subscription(id, id === 'sub_1' ? 'canceled' : 'trialing'),
        );
      },
    ],
  ])(
    'returns the winning group when its own duplicate %s, with no alert',
    async (_label, setUp) => {
      loseToSavedGroup();
      setUp();
      stripeMock.customersDel.mockRejectedValue(missing());
      await expect(call()).resolves.toMatchObject({ subscriptionId: 'sub_w', replayed: true });
      expect(errorLogs('Could not cancel')).toEqual([]);
      expect(errorLogs('Could not delete')).toEqual([]);
    },
  );
});

describe('createGroupWithSubscription — a save transaction the SDK retried', () => {
  it.each([
    ['with an attemptId', payload()],
    ['without an attemptId', payload({ attemptId: undefined })],
  ])(
    'neither duplicates meetings or positions nor reports a replay (%s)',
    async (_label, request) => {
      fakes.retryTransaction = true;
      const result = await call(request);
      expect(result.replayed).toBeUndefined();
      expect(count('meetings/')).toBe(1);
      expect(count(`groups/${result.groupId}/servicePositions/`)).toBe(2);
      expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
      expect(loggerModule.warn).not.toHaveBeenCalledWith(
        expect.stringContaining('concurrent call'),
      );
    },
  );
});

describe('createGroupWithSubscription — guards', () => {
  // An errored check says nothing about who holds the attempt: make no
  // Stripe change at all. The customer is recorded before any subscription
  // exists, so a resume or the cleanup job settles what is left.
  it('makes no Stripe change and ends its lease when a lease check errors', async () => {
    let reads = 0;
    fakes.onGet = (path) => {
      // Reservation reads: the claim, then recording the customer.
      if (path === RESERVATION && ++reads === 2) {
        throw Object.assign(new Error('UNAVAILABLE'), { code: 14 });
      }
    };
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(reservation().leaseAt.toMillis()).toBeLessThanOrEqual(Date.now() - LEASE_MS);
  });

  // Review probe: A's save failed, B took the attempt over and is reusing
  // sub_1, and A's renewal check errors. A must not cancel or delete.
  it('makes no Stripe change when the renewal before its cancel errors', async () => {
    fakes.failCommit = Object.assign(new Error('PERMISSION_DENIED'), { code: 7 });
    let groupReads = 0;
    let armed = false;
    fakes.afterGet = async (path) => {
      if (path === GROUP && ++groupReads === 3) {
        Object.assign(reservation(), { leaseId: 'callB', leaseAt: { toMillis: () => Date.now() } });
        armed = true;
      }
    };
    fakes.onGet = (path) => {
      if (armed && path === RESERVATION)
        throw Object.assign(new Error('UNAVAILABLE'), { code: 14 });
    };
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
    expect(reservation()).toMatchObject({ leaseId: 'callB', subscriptionId: 'sub_1' });
  });

  it('renews before each cancel retry, and stops once the attempt was taken over', async () => {
    fakes.failCommit = Object.assign(new Error('ABORTED'), { code: 10 });
    stripeMock.subscriptionsCancel.mockImplementationOnce(async () => {
      // The first try times out; meanwhile a retry takes the attempt over.
      Object.assign(reservation(), { leaseId: 'callB', leaseAt: { toMillis: () => Date.now() } });
      throw new Error('timeout');
    });
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledTimes(1);
    expect(reservation()).toMatchObject({ leaseId: 'callB', subscriptionId: 'sub_1' });
  });

  // Review repro: recording the subscription hit an errored check, so the
  // live sub_1 is unrecorded and only its customer is. A resume that fails
  // before billing must keep that record: deleting the customer is the only
  // way left to cancel sub_1.
  it('keeps a reservation that records only a customer when a resume fails early', async () => {
    let reads = 0;
    fakes.onGet = (path) => {
      // Reservation reads: claim, record customer, check, record subscription.
      if (path === RESERVATION && ++reads === 4) {
        throw Object.assign(new Error('UNAVAILABLE'), { code: 14 });
      }
    };
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(reservation()).toMatchObject({ customerId: 'cus_1' });
    expect(reservation().subscriptionId).toBeUndefined();

    fakes.onGet = () => undefined;
    stripeMock.customersCreate.mockRejectedValueOnce(
      Object.assign(new Error('Your card was declined.'), { type: 'StripeCardError' }),
    );
    await expect(call(payload({ paymentMethodId: 'pm_2' }))).rejects.toBeDefined();
    expect(reservation()).toMatchObject({ customerId: 'cus_1', status: 'pending' });
    expect(stripeMock.customersDel).not.toHaveBeenCalled();
  });

  it('refuses more than 50 meetings before touching Stripe', async () => {
    const meetings = Array.from({ length: 51 }, () => MEETING);
    await expect(call(payload({ meetings }))).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(stripeMock.customersCreate).not.toHaveBeenCalled();
    expect(reservation()).toBeUndefined();
  });
});
