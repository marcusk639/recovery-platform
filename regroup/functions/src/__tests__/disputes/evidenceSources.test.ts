// gatherEvidence: reads what the evidence mapper needs and uploads the files
// house money staff attached to the dispute (purpose dispute_evidence).
// Only files under that dispute's own Storage folder are ever read.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import {
  fileKey,
  gatherEvidence,
  type DisputeEvidenceRecord,
} from '../../disputes/evidenceSources';

type Doc = Record<string, any>;
const ts = (iso: string) => ({ toDate: () => new Date(iso) });

function fakeDb(docs: Record<string, Doc>) {
  return {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ exists: `${name}/${id}` in docs, data: () => docs[`${name}/${id}`] }),
      }),
      where: (f1: string, _o1: string, v1: unknown) => ({
        limit: () => ({
          get: async () => ({
            docs: Object.entries(docs)
              .filter(([p, d]) => p.startsWith(`${name}/`) && d[f1] === v1)
              .map(([p, d]) => ({ id: p.split('/')[1], data: () => d })),
          }),
        }),
      }),
    }),
  } as any;
}

const docs = (): Record<string, Doc> => ({
  'payments/pi_1': {
    stripePaymentIntentId: 'pi_1',
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    createdAt: ts('2026-11-01T15:00:00Z'),
    refundedAmountCents: 5000,
  },
  'payments/pi_0': {
    stripePaymentIntentId: 'pi_0',
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    createdAt: ts('2026-10-01T15:00:00Z'),
  },
  'payments/pi_f': {
    stripePaymentIntentId: 'pi_f',
    guestId: 'g1',
    amount: 80000,
    status: 'failed',
    createdAt: ts('2026-09-01T15:00:00Z'),
  },
  // Disputed or refunded earlier payments are not "without dispute or refund".
  'payments/pi_d': {
    stripePaymentIntentId: 'pi_d',
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    disputed: true,
    createdAt: ts('2026-08-01T15:00:00Z'),
  },
  'payments/pi_r': {
    stripePaymentIntentId: 'pi_r',
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    refundedAmountCents: 100,
    createdAt: ts('2026-07-01T15:00:00Z'),
  },
  'payments/pi_x': {
    stripePaymentIntentId: 'pi_x',
    guestId: 'g2',
    amount: 1000,
    status: 'succeeded',
    createdAt: ts('2026-09-01T15:00:00Z'),
  },
  'guests/g1': {
    firstName: 'Jordan',
    lastName: 'Rivera',
    email: 'j@example.com',
    phase: 'Phase 2',
  },
});

const record = (extra: Partial<DisputeEvidenceRecord> = {}): DisputeEvidenceRecord => ({
  disputeId: 'dp_1',
  houseId: 'house_1',
  paymentIntentId: 'pi_1',
  amountCents: 80000,
  staffEvidence: [],
  staffEvidenceFiles: {},
  ...extra,
});

const fakeStripe = () => {
  const create = jest.fn(async (p: { file: { name: string } }) => ({ id: `file_${p.file.name}` }));
  // Stripe confirms pi_0 only (priorPayments.test.ts covers the rest).
  const retrieve = jest.fn(async (id: string) => {
    if (id !== 'pi_0')
      throw Object.assign(new Error('missing'), {
        type: 'StripeInvalidRequestError',
        code: 'resource_missing',
      });
    return {
      id,
      status: 'succeeded',
      created: Date.parse('2026-10-01T15:00:00Z') / 1000,
      metadata: { guestId: 'g1' },
      latest_charge: { amount: 80000, disputed: false, refunded: false, amount_refunded: 0 },
    };
  });
  return {
    stripe: { files: { create }, paymentIntents: { retrieve } } as unknown as Stripe,
    create,
  };
};
const storage = () => ({
  read: jest.fn(async (path: string) => ({
    data: Buffer.from('pdf'),
    contentType: 'application/pdf',
    name: path.split('/').pop() as string,
  })),
});

describe('gatherEvidence', () => {
  it('reads the disputed payment, the resident and their earlier payments Stripe confirms', async () => {
    const { stripe } = fakeStripe();
    const { sources } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: storage() },
      record(),
    );

    expect(sources.disputedAmountCents).toBe(80000);
    expect(sources.disputedPaymentAt?.toISOString()).toBe('2026-11-01T15:00:00.000Z');
    expect(sources.refundedCents).toBe(5000);
    expect(sources.guest).toMatchObject({ firstName: 'Jordan' });
    expect(sources.priorPayments).toEqual([
      { at: new Date('2026-10-01T15:00:00Z'), amountCents: 80000 },
    ]);
  });

  it('copes with a payment or resident that is gone', async () => {
    const { stripe } = fakeStripe();
    const { sources } = await gatherEvidence(
      { db: fakeDb({}), stripe, storage: storage() },
      record({ paymentIntentId: null }),
    );
    expect(sources).toMatchObject({
      guest: null,
      priorPayments: [],
      disputedPaymentAt: null,
      refundedCents: 0,
    });
  });

  it('uploads each staff file once, with purpose dispute_evidence, and remembers the id', async () => {
    const { stripe, create } = fakeStripe();
    const reader = storage();
    const path = 'houses/house_1/dispute-evidence/dp_1/lease.pdf';

    const entry = { storagePath: path, kind: 'lease' as const };
    const { sources, fileUpdates } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence: [entry] }),
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: 'dispute_evidence',
        file: expect.objectContaining({ name: 'lease.pdf' }),
      }),
    );
    expect(sources.staffFiles).toEqual([{ kind: 'lease', stripeFileId: 'file_lease.pdf' }]);
    expect(fileUpdates).toEqual({ [fileKey(path)]: { stripeFileId: 'file_lease.pdf' } });

    // Second run: no new upload, no Storage read.
    create.mockClear();
    reader.read.mockClear();
    await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence: [entry], staffEvidenceFiles: fileUpdates }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('marks a staff file that is gone from Storage and answers without it', async () => {
    const { stripe, create } = fakeStripe();
    const reader = { read: jest.fn(async () => null) };
    const path = 'houses/house_1/dispute-evidence/dp_1/lease.pdf';
    const { sources, fileUpdates } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence: [{ storagePath: path, kind: 'lease' }] }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(sources.staffFiles).toEqual([]);
    expect(fileUpdates).toEqual({ [fileKey(path)]: { rejected: 'missing' } });
  });

  it('names each file sent to the issuer by its kind, never by what staff called it', async () => {
    const { stripe, create } = fakeStripe();
    const path = 'houses/house_1/dispute-evidence/dp_1/Serenity House lease FINAL.PDF';
    await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: storage() },
      record({ staffEvidence: [{ storagePath: path, kind: 'lease' }] }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ file: expect.objectContaining({ name: 'lease.pdf' }) }),
    );
  });

  it.each([
    'houses/other_house/dispute-evidence/dp_1/lease.pdf',
    'houses/house_1/dispute-evidence/dp_2/lease.pdf',
    'houses/house_1/documents/g1/lease.pdf',
    'houses/house_1/dispute-evidence/dp_1/../../documents/lease.pdf',
  ])("never reads a file outside this dispute's own folder (%s)", async (path) => {
    const { stripe, create } = fakeStripe();
    const reader = storage();
    const { sources, fileUpdates } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence: [{ storagePath: path, kind: 'lease' }] }),
    );
    expect(reader.read).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(sources.staffFiles).toEqual([]);
    expect(fileUpdates[fileKey(path)]).toEqual({ rejected: 'outside_folder' });
  });

  it('drops a file Stripe refuses (too big, wrong type) instead of blocking the answer', async () => {
    const { stripe, create } = fakeStripe();
    create.mockRejectedValue(
      Object.assign(new Error('too big'), { type: 'StripeInvalidRequestError', statusCode: 400 }),
    );
    const big = 'houses/house_1/dispute-evidence/dp_1/big.pdf';
    const { sources, fileUpdates } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: storage() },
      record({ staffEvidence: [{ storagePath: big, kind: 'other' }] }),
    );
    expect(sources.staffFiles).toEqual([]);
    expect(fileUpdates[fileKey(big)]).toEqual({ rejected: 'stripe_refused' });
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('refused'), {
      disputeId: 'dp_1',
      index: 0,
    });
  });

  it('lets any other upload error through, so the job retries', async () => {
    const { stripe, create } = fakeStripe();
    create.mockRejectedValue(new Error('connection reset'));
    await expect(
      gatherEvidence(
        { db: fakeDb(docs()), stripe, storage: storage() },
        record({
          staffEvidence: [
            { storagePath: 'houses/house_1/dispute-evidence/dp_1/a.pdf', kind: 'other' },
          ],
        }),
      ),
    ).rejects.toThrow('connection reset');
  });

  it('skips a malformed entry without failing the answer, and never reads it', async () => {
    const { stripe, create } = fakeStripe();
    const reader = storage();
    const { sources } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({
        staffEvidence: [
          { storagePath: 42, kind: 'lease' },
          { storagePath: 'houses/house_1/dispute-evidence/dp_1/a.pdf', kind: '__proto__' },
          null,
        ] as never,
      }),
    );
    expect(reader.read).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(sources.staffFiles).toEqual([]);
  });
});
