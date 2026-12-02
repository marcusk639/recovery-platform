// End to end through runAccountDeletion with the real Stripe ownership checks
// (only the Stripe client is faked): an attacker who planted a victim's billing
// ids in their own guest doc or user doc deletes their account, and the victim's
// customer survives and their subscription is not cancelled.
import { h, resetHarness } from './deletionHarness';

const mockStripe = {
  // list/search: the abandoned-checkout sweep (none here); it throws on a failure.
  customers: { retrieve: jest.fn(), del: jest.fn(), list: jest.fn(), search: jest.fn() },
  subscriptions: { retrieve: jest.fn(), cancel: jest.fn(), list: jest.fn() },
};

jest.mock('firebase-admin', () => require('./deletionHarness').adminModule);
jest.mock('firebase-functions/v2', () => require('./deletionHarness').functionsModule);
jest.mock('../../api/firestore', () => require('./deletionHarness').firestoreModule);
jest.mock('../../api/stripe', () => ({ stripe: mockStripe }));
jest.mock('../../accountDeletion/memberRecords', () => require('./deletionHarness').memberModule);
jest.mock(
  '../../accountDeletion/houseRecords',
  () => require('./deletionHarness').houseRecordsModule,
);
jest.mock('../../accountDeletion/personalData', () => require('./deletionHarness').personalModule);

import { logger } from 'firebase-functions';
import { runAccountDeletion } from '../../accountDeletion';

const NOW = '2026-10-20T00:00:00.000Z';
const ALL = ['operator', 'members', 'personal', 'userDoc', 'auth'];

beforeEach(() => {
  resetHarness();
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  mockStripe.customers.del.mockResolvedValue({ deleted: true });
  mockStripe.customers.list.mockResolvedValue({ data: [], has_more: false });
  mockStripe.customers.search.mockResolvedValue({ data: [], has_more: false });
  mockStripe.subscriptions.list.mockResolvedValue({ data: [] });
  mockStripe.subscriptions.cancel.mockResolvedValue({ status: 'canceled' });
});

describe('account deletion with planted billing ids', () => {
  it("does not delete a co-resident's customer copied into the attacker's guest doc", async () => {
    h.users = { attacker: { id: 'attacker' } };
    h.guests = { forged: { userId: 'attacker', houseId: 'h1', stripeCustomerId: 'cus_victim' } };
    mockStripe.customers.retrieve.mockResolvedValue({
      id: 'cus_victim',
      metadata: { userId: 'victim-uid' },
    });

    const result = await runAccountDeletion('attacker', NOW);

    expect(result.completed).toEqual(ALL);
    expect(mockStripe.customers.retrieve).toHaveBeenCalledWith('cus_victim');
    expect(mockStripe.customers.del).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'accountDeletion.stripe_not_owned',
      expect.objectContaining({ uid: 'attacker', id: 'cus_victim' }),
    );
  });

  it("stops without cancelling a subscription that is not the user's, and records why", async () => {
    // Planted ids (a user doc recreated before the rules fix) and an operator's
    // own subscription that lacks metadata look the same here: either way it is
    // not cancelled, so the deletion must not complete and claim it was.
    h.users = {
      attacker: {
        id: 'attacker',
        subscriptionMetadata: { subscriptionId: 'sub_victim', customerId: 'cus_victim' },
      },
    };
    mockStripe.subscriptions.retrieve.mockResolvedValue({
      id: 'sub_victim',
      metadata: { userId: 'victim-uid' },
      customer: 'cus_victim',
    });

    const err = await runAccountDeletion('attacker', NOW).catch((e) => e);

    expect(err).toMatchObject({
      name: 'BillingNotVerifiedError',
      step: 'operator',
      partial: false,
    });
    expect(mockStripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(mockStripe.customers.del).not.toHaveBeenCalled();
    expect(h.deletions.attacker).toMatchObject({
      lastError: 'operator',
      billingUnverified: { subscriptionId: 'sub_victim', reason: 'metadata-mismatch' },
    });
    expect(h.deletions.attacker.completed).toEqual([]);
    expect(h.users.attacker).toBeDefined();
    expect(h.deleteUser).not.toHaveBeenCalled();
  });

  it("S4 review: a Stripe failure sweeping abandoned checkout customers stops the deletion, keeping the account, and leaves another uid's customer", async () => {
    h.users = { attacker: { id: 'attacker', email: 'op@example.com' } };
    mockStripe.customers.list.mockResolvedValue({
      has_more: false,
      data: [{ id: 'cus_victim', created: 1, metadata: { userId: 'victim-uid', purpose: 'regroup_checkout' } }],
    });
    mockStripe.customers.search.mockRejectedValue(Object.assign(new Error('search down'), { type: 'StripeAPIError' }));

    await expect(runAccountDeletion('attacker', NOW)).rejects.toThrow('search down');

    expect(mockStripe.customers.list).toHaveBeenCalledWith({ email: 'op@example.com', limit: 100 });
    expect(mockStripe.customers.del).not.toHaveBeenCalled();
    expect(h.deletions.attacker.lastError).toBe('personal');
    expect(h.deleteUser).not.toHaveBeenCalled();
  });
});

