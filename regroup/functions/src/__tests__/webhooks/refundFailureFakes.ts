// Fakes for the failed-refund suites: a Stripe with one $1,000 destination
// charge (fee 3680, margin 750), its transfer, refunds, reversals and payback
// transfers; and just enough Firestore (transactions, dotted field paths,
// increments) for the payment, guest and audit records. Each suite declares
// its own jest.mock calls.
import type Stripe from 'stripe';

type Doc = Record<string, any>;

export const ctx = { eventId: 'evt_1', eventType: 'refund.failed', deployedLivemode: false };

export function fakeDb(docs: Record<string, Doc>) {
  const getPath = (path: string, field: string) =>
    field.split('.').reduce((v: any, k) => (v === null || v === undefined ? undefined : v[k]), docs[path]);
  const setPath = (target: Doc, field: string, value: unknown) => {
    const keys = field.split('.');
    let node = target;
    for (const k of keys.slice(0, -1)) node = node[k] = node[k] ?? {};
    const last = keys[keys.length - 1];
    node[last] =
      value && typeof value === 'object' && '__increment' in (value as Doc)
        ? (node[last] ?? 0) + (value as Doc).__increment
        : value;
  };
  const apply = (path: string, data: Doc) => {
    // As Firestore does (found by the payment suite): an update needs a field.
    if (Object.keys(data).length === 0) {
      throw new Error('Update() requires either a single JavaScript object or field/value pairs');
    }
    const target = (docs[path] = docs[path] ?? {});
    for (const [field, value] of Object.entries(data)) setPath(target, field, value);
  };
  const snap = (path: string) => ({
    exists: path in docs,
    get: (field: string) => getPath(path, field),
    data: () => docs[path],
  });
  const ref = (path: string) => ({
    path,
    get: async () => snap(path),
    update: async (data: Doc) => apply(path, data),
  });
  return {
    collection: (name: string) => ({
      doc: (id: string) => ref(`${name}/${id}`),
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => ({
          docs: Object.keys(docs)
            .filter((path) => path.startsWith(`${name}/`) && docs[path][field] === value)
            .map((path) => ({ data: () => docs[path] })),
        }),
      }),
    }),
    runTransaction: async (fn: (txn: any) => Promise<any>) =>
      fn({
        get: async ({ path }: { path: string }) => snap(path),
        update: ({ path }: { path: string }, data: Doc) => apply(path, data),
        set: ({ path }: { path: string }, data: Doc) => apply(path, data),
      }),
  } as any;
}

/** A $1,000 rent payment applied to the balance, refunded and restored. */
export const paidAndRestored = (restored = 100000): Record<string, Doc> => ({
  'payments/pi_1': {
    houseId: 'house_1',
    guestId: 'g1',
    amount: 100000,
    rentApplied: true,
    rentAppliedAmountCents: 100000,
    refundRestoredCents: restored,
    refundedAmountCents: restored,
  },
  'guests/g1': { rentOwed: restored },
});

export interface FakeRefund {
  id: string;
  amount: number;
  status: string;
  created: number;
  transfer_reversal?: string | null;
  failure_reason?: string | null;
  metadata?: Record<string, string>;
}

export function fakeStripe() {
  const state = {
    refunds: [] as FakeRefund[],
    transfers: {
      tr_1: {
        id: 'tr_1',
        amount: 100000,
        amount_reversed: 0,
        destination: 'acct_house',
        currency: 'usd',
      },
    } as Record<
      string,
      {
        id: string;
        amount: number;
        amount_reversed: number;
        destination: string;
        currency: string;
        transfer_group?: string;
        metadata?: Record<string, string>;
      }
    >,
    reversals: {} as Record<
      string,
      Array<{ id: string; amount: number; metadata: Record<string, string> }>
    >,
    created: [] as Array<{ params: Record<string, any>; key?: string }>,
    missing: false,
  };
  let n = 0;
  const charge = () => ({
    id: 'ch_1',
    amount: 100000,
    application_fee_amount: 3680,
    metadata: { platformMarginCents: '750', houseId: 'house_1' },
    payment_intent: 'pi_1',
    transfer: 'tr_1',
    // Stripe lowers it again when a refund fails (test mode, 2026-12-01).
    amount_refunded: state.refunds
      .filter((r) => r.status !== 'failed' && r.status !== 'canceled')
      .reduce((s, r) => s + r.amount, 0),
  });
  const reverse = (transferId: string, amount: number, metadata: Record<string, string>) => {
    const r = { id: `trr_${++n}`, amount, metadata };
    (state.reversals[transferId] = state.reversals[transferId] ?? []).push(r);
    state.transfers[transferId].amount_reversed += amount;
    return r;
  };
  const stripe = {
    refunds: {
      retrieve: jest.fn(async (id: string) => {
        if (state.missing)
          throw Object.assign(new Error('No such refund'), {
            type: 'StripeInvalidRequestError',
            code: 'resource_missing',
          });
        return { ...state.refunds.find((r) => r.id === id), charge: 'ch_1' };
      }),
      list: jest.fn(async () => ({ data: state.refunds.map((r) => ({ ...r, charge: 'ch_1' })) })),
    },
    charges: { retrieve: jest.fn(async () => charge()) },
    transfers: {
      retrieve: jest.fn(async (id: string) => ({ ...state.transfers[id] })),
      listReversals: jest.fn(async (id: string) => ({ data: state.reversals[id] ?? [] })),
      createReversal: jest.fn(
        async (id: string, p: { amount: number; metadata: Record<string, string> }) =>
          reverse(id, p.amount, p.metadata),
      ),
      create: jest.fn(async (p: Record<string, any>, opts?: { idempotencyKey?: string }) => {
        state.created.push({ params: p, key: opts?.idempotencyKey });
        const id = `tr_pb${++n}`;
        state.transfers[id] = {
          id,
          amount: p.amount,
          amount_reversed: 0,
          destination: p.destination,
          currency: p.currency,
          transfer_group: p.transfer_group,
          metadata: p.metadata,
        };
        return state.transfers[id];
      }),
      list: jest.fn(async (p: { transfer_group?: string }) => ({
        data: Object.values(state.transfers).filter((t) => t.transfer_group === p.transfer_group),
      })),
    },
  };
  return { stripe: stripe as unknown as Stripe & typeof stripe, state, reverse };
}
