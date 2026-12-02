/**
 * Fakes for refundRentPayment's tests: an in-memory Firestore (docs keyed by
 * "collection/id", a transaction with get/create, merge sets), a Stripe whose
 * charge behaves as a $1,000 destination card charge to the house (RENT-060's
 * numbers), and recorders for log lines and pushes.
 *
 * Usage (factories read this module lazily, so its state is shared):
 *   jest.mock('firebase-admin', () => jest.requireActual('./helpers/refundFakes').adminMock());
 */
export type Doc = Record<string, unknown>;

export const store: Record<string, Doc> = {};
export const writes: Array<{ op: string; path: string; data: Doc }> = [];
export const logs: Array<{ level: string; args: unknown[] }> = [];
export const tiers: Record<string, string> = {};

const snapOf = (path: string) => {
  const data = store[path];
  return { exists: !!data, get: (f: string) => data?.[f], data: () => data };
};

const refOf = (name: string, id: string) => {
  const path = `${name}/${id}`;
  return {
    path,
    get: async () => snapOf(path),
    set: async (data: Doc, opts?: { merge?: boolean }) => {
      writes.push({ op: 'set', path, data });
      store[path] = opts?.merge ? { ...store[path], ...data } : { ...data };
    },
  };
};

export function adminMock() {
  const firestore = () => ({
    collection: (name: string) => ({
      doc: (id: string) => refOf(name, id),
      where: (field: string, _op: string, value: unknown) => ({
        get: async () => ({
          docs: Object.entries(store)
            .filter(([path, d]) => path.startsWith(`${name}/`) && d[field] === value)
            .map(([, d]) => ({ data: () => d })),
        }),
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (ref: { path: string }) => snapOf(ref.path),
        create: (ref: { path: string }, data: Doc) => {
          if (store[ref.path]) throw new Error(`already exists: ${ref.path}`);
          writes.push({ op: 'create', path: ref.path, data });
          store[ref.path] = { ...data };
        },
      }),
  });
  return { firestore, __esModule: true, default: { firestore } };
}

export const loggerMock = () => {
  const at =
    (level: string) =>
    (...args: unknown[]) =>
      logs.push({ level, args });
  return { logger: { info: at('info'), warn: at('warn'), error: at('error'), debug: at('debug') } };
};

export const roleStoreMock = () => ({
  readRoleTier: async (houseId: string, uid: string) => tiers[`${houseId}_${uid}`] ?? null,
  staffUids: async (houseId: string, opts: { peerLeaders?: boolean; managers?: boolean } = {}) =>
    Object.entries(tiers)
      .filter(([key]) => key.startsWith(`${houseId}_`))
      .filter(
        ([, tier]) =>
          tier === 'owner' ||
          (tier === 'manager' && opts.managers !== false) ||
          (tier === 'peerLeader' && opts.peerLeaders !== false),
      )
      .map(([key]) => key.slice(houseId.length + 1)),
});

export const push = { send: jest.fn() };
export const deliveryMock = () => ({
  deliverToStaff: (...args: unknown[]) => push.send(...args),
});

// ── Stripe ────────────────────────────────────────────────────────────────────

export const RENT = 100000;
export const HOUSE_ACCOUNT = 'acct_house1';

export const stripeState = {
  intentHouseId: 'h1',
  chargeStatus: 'succeeded',
  disputed: false,
  destination: HOUSE_ACCOUNT as string | null,
  margin: '750' as string | undefined,
  refunds: [] as Array<{ id: string; amount: number; status: string; metadata: Doc }>,
  createError: null as Error | null,
  /** Reversals on the house's transfer, as the charge.refunded webhook makes them. */
  reversals: [] as Array<{ amount: number; metadata: Doc }>,
  /** Makes the webhook reverse a new refund's share before the callable reads on. */
  webhookWinsRace: false,
  /** Transfers that paid the house back for failed refunds (refundPayback.ts). */
  paybacks: [] as Array<{ id: string; amount: number; amount_reversed: number }>,
};

const charge = () => ({
  id: 'ch_1',
  amount: RENT,
  // Stripe lowers it again when a refund fails or is canceled.
  amount_refunded: stripeState.refunds
    .filter((r) => r.status !== 'failed' && r.status !== 'canceled')
    .reduce((s, r) => s + r.amount, 0),
  application_fee_amount: 3680,
  status: stripeState.chargeStatus,
  disputed: stripeState.disputed,
  transfer: 'tr_1',
  transfer_data: { destination: stripeState.destination },
  destination: stripeState.destination,
  metadata: stripeState.margin === undefined ? {} : { platformMarginCents: stripeState.margin },
});

export const stripe = {
  paymentIntents: {
    retrieve: jest.fn(async (id: string) => ({
      id,
      metadata: { houseId: stripeState.intentHouseId, guestId: 'g1' },
      latest_charge: charge(),
    })),
  },
  refunds: {
    list: jest.fn(async () => ({ data: [...stripeState.refunds] })),
    create: jest.fn(async (params: { amount: number; metadata: Doc }) => {
      if (stripeState.createError) throw stripeState.createError;
      const refund = {
        id: `re_${stripeState.refunds.length + 1}`,
        amount: params.amount,
        status: 'succeeded',
        metadata: params.metadata,
      };
      stripeState.refunds.push(refund);
      if (stripeState.webhookWinsRace) {
        stripeState.reversals.push({
          amount: Math.round(params.amount * 0.9925),
          metadata: { refundId: refund.id },
        });
      }
      return refund;
    }),
  },
  transfers: {
    retrieve: jest.fn(async () => ({
      id: 'tr_1',
      amount: RENT,
      amount_reversed: stripeState.reversals.reduce((s, r) => s + r.amount, 0),
    })),
    listReversals: jest.fn(async () => ({ data: [...stripeState.reversals] })),
    list: jest.fn(async () => ({ data: [...stripeState.paybacks] })),
  },
};

export function resetFakes(): void {
  for (const k of Object.keys(store)) delete store[k];
  for (const k of Object.keys(tiers)) delete tiers[k];
  writes.length = 0;
  logs.length = 0;
  Object.assign(stripeState, {
    intentHouseId: 'h1',
    chargeStatus: 'succeeded',
    disputed: false,
    destination: HOUSE_ACCOUNT,
    margin: '750',
    refunds: [],
    createError: null,
    reversals: [],
    webhookWinsRace: false,
    paybacks: [],
  });
  push.send.mockReset();
  push.send.mockResolvedValue({ outcome: 'sent', sent: 1 });
  for (const group of Object.values(stripe)) {
    for (const fn of Object.values(group)) (fn as jest.Mock).mockClear();
  }
  // A house of the owner, with a manager, a peer leader and a resident; and another house.
  store['houses/h1'] = {
    ownerId: 'owner',
    superAdminId: 'owner',
    stripeAccountId: HOUSE_ACCOUNT,
    timezone: 'America/Los_Angeles',
  };
  store['houses/h2'] = {
    ownerId: 'otherOwner',
    superAdminId: 'otherOwner',
    stripeAccountId: 'acct_2',
  };
  store['payments/pi_1'] = {
    houseId: 'h1',
    guestId: 'g1',
    stripePaymentIntentId: 'pi_1',
    status: 'succeeded',
    amount: RENT,
    currency: 'usd',
    // Nov 3 2026 18:00 UTC: Nov 3 in Los Angeles.
    createdAt: { toDate: () => new Date('2026-11-03T18:00:00Z') },
  };
  store['users/mgr'] = { firstName: 'Morgan', lastName: 'Lee' };
  store['guests/g1'] = { firstName: 'Rita', lastName: 'Resident', email: 'rita@example.com' };
  tiers.h1_owner = 'owner';
  tiers.h1_mgr = 'manager';
  tiers.h1_peer = 'peerLeader';
  tiers.h1_res = 'resident';
  tiers.h2_otherOwner = 'owner';
}
