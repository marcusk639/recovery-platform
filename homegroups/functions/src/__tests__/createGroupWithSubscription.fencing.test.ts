/**
 * createGroupWithSubscription lease fencing. A call can outlive its 180 s
 * lease (Cloud Run keeps running code past timeoutSeconds; Stripe calls
 * retry). Once another call has taken the lease over, the stale call must
 * not save the group, must clean up only what is its own, and must never
 * report success over a dead subscription. Also covers the outcomes the
 * call cannot know: a subscription request or a commit that errored after
 * it may have taken effect.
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
const GROUP = `groups/${GROUP_ID}`;
const RESERVATION = `groupCreationAttempts/${GROUP_ID}`;
const reservation = () => fakes.store[RESERVATION];
const flush = () => new Promise((resolve) => setImmediate(resolve));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Another call takes this attempt's lease over, recording `fields`. */
const takeLease = (fields: Record<string, unknown> = {}) =>
  Object.assign(reservation(), {
    leaseId: 'other-call',
    leaseAt: { toMillis: () => Date.now() },
    ...fields,
  });

/** Runs `fn` when the group is read for the Nth time (1: claim, 2: commit). */
function onGroupRead(n: number, fn: () => void) {
  let reads = 0;
  fakes.onGet = (path) => {
    if (path === GROUP && ++reads === n) fn();
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  resetFakes();
});
afterEach(() => jest.restoreAllMocks());

describe('createGroupWithSubscription — a call that outlived its lease', () => {
  it('cannot save the group on a subscription the resumed call killed (review repro)', async () => {
    const canceled = new Set<string>();
    const subsOf: Record<string, string[]> = {};
    let customers = 0;
    stripeMock.customersCreate.mockImplementation(async () => ({ id: `cus_${++customers}` }));
    // Deleting a Stripe customer cancels its subscriptions.
    stripeMock.customersDel.mockImplementation(async (id: string) => {
      (subsOf[id] || []).forEach((s) => canceled.add(s));
      return { deleted: true };
    });
    stripeMock.subscriptionsCancel.mockImplementation(async (id: string) => {
      canceled.add(id);
      return {};
    });
    stripeMock.subscriptionsRetrieve.mockImplementation(async (id: string) =>
      subscription(id, canceled.has(id) ? 'canceled' : 'trialing'),
    );
    const slowA = deferred<unknown>();
    const slowB = deferred<unknown>();
    stripeMock.subscriptionsCreate
      .mockImplementationOnce(async (p: any) => {
        (subsOf[p.customer] ||= []).push('sub_A'); // created; the response is slow
        return slowA.promise;
      })
      .mockImplementationOnce(async (p: any) => {
        (subsOf[p.customer] ||= []).push('sub_B');
        return slowB.promise;
      });

    const realNow = Date.now;
    let offset = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => realNow() + offset);
    const a = call(payload({ paymentMethodId: 'pm_A' }));
    for (let i = 0; i < 10; i++) await flush();
    offset = LEASE_MS + 1_000; // A is still running
    const b = call(payload({ paymentMethodId: 'pm_B' }));
    for (let i = 0; i < 10; i++) await flush();
    slowA.resolve(subscription('sub_A'));
    await expect(a).rejects.toMatchObject({ code: 'aborted' });
    slowB.resolve(subscription('sub_B'));
    const result = await b;

    expect(result).toMatchObject({ success: true, subscriptionId: 'sub_B' });
    expect(fakes.store[GROUP].stripeSubscriptionId).toBe('sub_B');
    expect(canceled.has('sub_B')).toBe(false);
    expect(canceled.has('sub_A')).toBe(true);
  });

  it('stops before creating a subscription, deleting only its own customer, when its lease is taken meanwhile', async () => {
    stripeMock.customersCreate.mockImplementationOnce(async () => {
      takeLease({ customerId: 'cus_theirs' });
      return { id: 'cus_mine' };
    });
    await expect(call()).rejects.toMatchObject({ code: 'aborted' });
    expect(stripeMock.subscriptionsCreate).not.toHaveBeenCalled();
    expect(stripeMock.customersDel.mock.calls).toEqual([['cus_mine', expect.anything()]]);
    expect(reservation()).toMatchObject({ leaseId: 'other-call', customerId: 'cus_theirs' });
  });

  it('cancels its new subscription when its lease is taken while Stripe creates it', async () => {
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      takeLease();
      return subscription('sub_1');
    });
    await expect(call()).rejects.toMatchObject({ code: 'aborted' });
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_1', expect.anything());
    expect(groupPaths()).toEqual([]);
  });

  it('keeps that subscription when the reservation records it for the call that took over', async () => {
    stripeMock.subscriptionsCreate.mockImplementationOnce(async () => {
      takeLease({ subscriptionId: 'sub_1' });
      return subscription('sub_1');
    });
    await expect(call()).rejects.toMatchObject({ code: 'aborted' });
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
  });

  it('is fenced at commit: losing the lease just before saving writes nothing', async () => {
    onGroupRead(2, () => takeLease({ subscriptionId: 'sub_theirs' }));
    await expect(call()).rejects.toMatchObject({ code: 'aborted' });
    expect(groupPaths()).toEqual([]);
    expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_1', expect.anything());
  });

  it.each([
    ['trialing', true],
    ['canceled', false],
  ])(
    'finding the group saved by another call, reports success only if its subscription is live (%s)',
    async (status, succeeds) => {
      onGroupRead(2, () => {
        fakes.store[GROUP] = {
          admins: [UID],
          stripeSubscriptionId: 'sub_winner',
          stripeCustomerId: 'cus_w',
        };
        takeLease({ subscriptionId: 'sub_winner', status: 'complete' });
      });
      stripeMock.subscriptionsRetrieve.mockResolvedValue(subscription('sub_winner', status));
      const outcome = call();
      if (succeeds) {
        await expect(outcome).resolves.toMatchObject({
          subscriptionId: 'sub_winner',
          replayed: true,
        });
      } else {
        await expect(outcome).rejects.toMatchObject({ code: 'internal' });
        expect(loggerModule.error).toHaveBeenCalledWith(
          expect.stringContaining('not live'),
          expect.objectContaining({ subscriptionId: 'sub_winner' }),
        );
      }
      expect(stripeMock.subscriptionsCancel).toHaveBeenCalledWith('sub_1', expect.anything());
    },
  );
});

describe('createGroupWithSubscription — outcomes the call cannot know', () => {
  it('deletes its customer when subscriptions.create errors, since Stripe may have created it', async () => {
    stripeMock.subscriptionsCreate.mockRejectedValueOnce(
      Object.assign(new Error('socket hang up'), { type: 'StripeConnectionError' }),
    );
    await expect(call()).rejects.toMatchObject({ code: 'internal' });
    expect(stripeMock.customersDel).toHaveBeenCalledWith('cus_1', expect.anything());
    expect(reservation()).toBeUndefined();
  });

  it('keeps the reservation, lease already expired, when that customer cannot be deleted', async () => {
    stripeMock.subscriptionsCreate.mockRejectedValueOnce(new Error('timeout'));
    stripeMock.customersDel.mockRejectedValue(new Error('stripe down'));
    await expect(call()).rejects.toMatchObject({ code: 'internal' });
    expect(reservation()).toMatchObject({ status: 'pending', customerId: 'cus_1' });
    expect(reservation().leaseAt.toMillis()).toBeLessThanOrEqual(Date.now() - LEASE_MS);
  });

  it.each([
    ['DEADLINE_EXCEEDED', 4],
    ['UNAVAILABLE', 14],
    ['UNKNOWN', 2],
  ])('treats a %s commit with no group found as an unknown outcome', async (_name, code) => {
    fakes.failCommit = Object.assign(new Error('commit'), { code });
    await expect(call()).rejects.toMatchObject({ code: 'unavailable' });
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(reservation()).toMatchObject({ status: 'pending', subscriptionId: 'sub_1' });

    // The lease is already expired, so an immediate retry resumes it.
    const retry = await call(payload({ paymentMethodId: 'pm_2' }));
    expect(retry.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCreate).toHaveBeenCalledTimes(1);
  });

  it('bounds every Stripe call it makes with a timeout and one network retry', async () => {
    await call();
    for (const mock of [stripeMock.customersCreate, stripeMock.subscriptionsCreate]) {
      expect(mock.mock.calls[0][1]).toMatchObject({ timeout: 10_000, maxNetworkRetries: 1 });
    }
  });
});
