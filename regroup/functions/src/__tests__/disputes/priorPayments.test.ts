// verifiedPriorPayments: the earlier payments the rent ledger tells the card
// issuer about. Only what Stripe itself vouches for: never a payment house
// staff recorded by hand (cash, check), never a payments doc a manager wrote
// to look like a Stripe one, and always with Stripe's amount and date.
import type Stripe from 'stripe';
import { PRIOR_PAYMENTS_CITED, verifiedPriorPayments } from '../../disputes/priorPayments';

type Doc = Record<string, any>;
const tsOf = (iso: string) => ({ toMillis: () => Date.parse(iso), toDate: () => new Date(iso) });
const OCT = '2026-10-01T15:00:00Z';

function fakeDb(docs: Record<string, Doc>) {
  return {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => ({
        limit: () => ({
          get: async () => ({
            docs: Object.entries(docs)
              .filter(([p, d]) => p.startsWith(`${name}/`) && d[field] === value)
              .map(([p, d]) => ({ id: p.split('/')[1], data: () => d })),
          }),
        }),
      }),
    }),
  } as any;
}

/** A payments doc as the Stripe webhook writes it (id = stripePaymentIntentId). */
const stripeDoc = (id: string, extra: Doc = {}): Record<string, Doc> => ({
  [`payments/${id}`]: {
    stripePaymentIntentId: id,
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    createdAt: tsOf(OCT),
    ...extra,
  },
});

const intent = (id: string, extra: Doc = {}, charge: Doc = {}) => ({
  id,
  status: 'succeeded',
  created: Date.parse(OCT) / 1000,
  metadata: { guestId: 'g1' },
  latest_charge: { amount: 80000, disputed: false, refunded: false, amount_refunded: 0, ...charge },
  ...extra,
});

const missing = () =>
  Object.assign(new Error('No such payment_intent'), {
    type: 'StripeInvalidRequestError',
    code: 'resource_missing',
  });

function fakeStripe(intents: Record<string, unknown>) {
  const retrieve = jest.fn(async (id: string) => {
    if (id in intents) return intents[id];
    throw missing();
  });
  return { stripe: { paymentIntents: { retrieve } } as unknown as Stripe, retrieve };
}

const run = (docs: Record<string, Doc>, stripe: Stripe, disputed: string | null = 'pi_disputed') =>
  verifiedPriorPayments({ db: fakeDb(docs), stripe }, 'g1', disputed);

describe('verifiedPriorPayments', () => {
  it('cites a Stripe payment Stripe confirms, with the charge expanded', async () => {
    const { stripe, retrieve } = fakeStripe({ pi_0: intent('pi_0') });
    expect(await run(stripeDoc('pi_0'), stripe)).toEqual([
      { at: new Date(OCT), amountCents: 80000 },
    ]);
    expect(retrieve).toHaveBeenCalledWith('pi_0', { expand: ['latest_charge'] });
  });

  it('never cites a payment house staff recorded by hand (cash, check, Venmo, Zelle)', async () => {
    const docs = {
      'payments/manual_1': {
        guestId: 'g1',
        amount: 80000,
        status: 'succeeded',
        description: 'Manual Payment — Cash',
        createdAt: tsOf(OCT),
      },
    };
    const { stripe, retrieve } = fakeStripe({});
    expect(await run(docs, stripe)).toEqual([]);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('never cites a doc a manager wrote to look like a Stripe payment', async () => {
    // The rules let a manager create any payments doc; Stripe has no such intent,
    // or it names another id.
    const docs = {
      ...stripeDoc('pi_forged'),
      'payments/other_id': { ...stripeDoc('pi_0')['payments/pi_0'] },
    };
    const { stripe, retrieve } = fakeStripe({ pi_0: intent('pi_0') });
    expect(await run(docs, stripe)).toEqual([]);
    expect(retrieve).not.toHaveBeenCalledWith('other_id', expect.anything());
  });

  it.each([
    ['refunded in part', {}, { amount_refunded: 100 }],
    ['refunded', {}, { refunded: true }],
    ['disputed', {}, { disputed: true }],
    ['not succeeded', { status: 'processing' }, {}],
    ["another resident's", { metadata: { guestId: 'g2' } }, {}],
    ['without a charge', { latest_charge: null }, {}],
  ])('never cites a payment Stripe shows as %s', async (_label, extra, charge) => {
    const { stripe } = fakeStripe({ pi_0: intent('pi_0', extra, charge) });
    expect(await run(stripeDoc('pi_0'), stripe)).toEqual([]);
  });

  it("uses Stripe's amount and date, not the stored ones", async () => {
    const docs = stripeDoc('pi_0', { amount: 99999, createdAt: tsOf('2026-11-20T00:00:00Z') });
    const { stripe } = fakeStripe({ pi_0: intent('pi_0') });
    expect(await run(docs, stripe)).toEqual([{ at: new Date(OCT), amountCents: 80000 }]);
  });

  it('leaves out the disputed payment, and ones the record already shows refunded or disputed', async () => {
    const docs = {
      ...stripeDoc('pi_disputed'),
      ...stripeDoc('pi_r', { refundedAmountCents: 100 }),
      ...stripeDoc('pi_d', { disputed: true }),
      ...stripeDoc('pi_x', { guestId: 'g2' }),
    };
    const { stripe, retrieve } = fakeStripe({});
    expect(await run(docs, stripe)).toEqual([]);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('asks Stripe about the latest few only, and lists them oldest first', async () => {
    const docs: Record<string, Doc> = {};
    const intents: Record<string, unknown> = {};
    for (let m = 1; m <= PRIOR_PAYMENTS_CITED + 3; m += 1) {
      const iso = new Date(Date.UTC(2025, m, 1, 15)).toISOString();
      Object.assign(docs, stripeDoc(`pi_${m}`, { createdAt: tsOf(iso) }));
      intents[`pi_${m}`] = intent(`pi_${m}`, { created: Date.parse(iso) / 1000 });
    }
    const { stripe, retrieve } = fakeStripe(intents);

    const cited = await run(docs, stripe);

    expect(retrieve).toHaveBeenCalledTimes(PRIOR_PAYMENTS_CITED);
    expect(retrieve).not.toHaveBeenCalledWith('pi_1', expect.anything());
    expect(cited).toHaveLength(PRIOR_PAYMENTS_CITED);
    expect(cited[0].at < cited[cited.length - 1].at).toBe(true);
  });

  it('lets any other Stripe error through, so the job retries rather than under-citing', async () => {
    const { stripe, retrieve } = fakeStripe({});
    retrieve.mockRejectedValue(
      Object.assign(new Error('rate limited'), { type: 'StripeRateLimitError' }),
    );
    await expect(run(stripeDoc('pi_0'), stripe)).rejects.toThrow('rate limited');
  });
});
