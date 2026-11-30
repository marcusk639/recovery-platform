// gatherEvidence: reads what the evidence mapper needs and uploads the files
// house money staff attached to the dispute (purpose dispute_evidence).
// Only files under that dispute's own Storage folder are ever read.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { gatherEvidence, type DisputeEvidenceRecord } from '../../disputes/evidenceSources';

type Doc = Record<string, any>;
const ts = (iso: string) => ({ toDate: () => new Date(iso) });

function fakeDb(docs: Record<string, Doc>) {
  return {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ exists: `${name}/${id}` in docs, data: () => docs[`${name}/${id}`] }),
      }),
      where: (f1: string, _o1: string, v1: unknown) => ({
        where: (f2: string, _o2: string, v2: unknown) => ({
          limit: () => ({
            get: async () => ({
              docs: Object.entries(docs)
                .filter(([p, d]) => p.startsWith(`${name}/`) && d[f1] === v1 && d[f2] === v2)
                .map(([p, d]) => ({ id: p.split('/')[1], data: () => d })),
            }),
          }),
        }),
      }),
    }),
  } as any;
}

const docs = (): Record<string, Doc> => ({
  'payments/pi_1': {
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    createdAt: ts('2026-11-01T15:00:00Z'),
    refundedAmountCents: 5000,
  },
  'payments/pi_0': {
    guestId: 'g1',
    amount: 80000,
    status: 'succeeded',
    createdAt: ts('2026-10-01T15:00:00Z'),
  },
  'payments/pi_f': {
    guestId: 'g1',
    amount: 80000,
    status: 'failed',
    createdAt: ts('2026-09-01T15:00:00Z'),
  },
  'payments/pi_x': {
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
  ...extra,
});

const fakeStripe = () => {
  const create = jest.fn(async (p: { file: { name: string } }) => ({ id: `file_${p.file.name}` }));
  return { stripe: { files: { create } } as unknown as Stripe, create };
};
const storage = () => ({
  read: jest.fn(async (path: string) => ({
    data: Buffer.from('pdf'),
    contentType: 'application/pdf',
    name: path.split('/').pop() as string,
  })),
});

describe('gatherEvidence', () => {
  it('reads the disputed payment, the resident and their earlier succeeded payments', async () => {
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

    const { sources, staffEvidence } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence: [{ storagePath: path, kind: 'lease' }] }),
    );

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: 'dispute_evidence',
        file: expect.objectContaining({ name: 'lease.pdf' }),
      }),
    );
    expect(sources.staffFiles).toEqual([{ kind: 'lease', stripeFileId: 'file_lease.pdf' }]);
    expect(staffEvidence[0]).toMatchObject({ storagePath: path, stripeFileId: 'file_lease.pdf' });

    // Second run: no new upload, no Storage read.
    create.mockClear();
    reader.read.mockClear();
    await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence }),
    );
    expect(create).not.toHaveBeenCalled();
    expect(reader.read).not.toHaveBeenCalled();
  });

  it.each([
    'houses/other_house/dispute-evidence/dp_1/lease.pdf',
    'houses/house_1/dispute-evidence/dp_2/lease.pdf',
    'houses/house_1/documents/g1/lease.pdf',
    'houses/house_1/dispute-evidence/dp_1/../../documents/lease.pdf',
  ])("never reads a file outside this dispute's own folder (%s)", async (path) => {
    const { stripe, create } = fakeStripe();
    const reader = storage();
    const { sources, staffEvidence } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: reader },
      record({ staffEvidence: [{ storagePath: path, kind: 'lease' }] }),
    );
    expect(reader.read).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(sources.staffFiles).toEqual([]);
    expect(staffEvidence[0]).toMatchObject({ rejected: 'outside_folder' });
  });

  it('drops a file Stripe refuses (too big, wrong type) instead of blocking the answer', async () => {
    const { stripe, create } = fakeStripe();
    create.mockRejectedValue(
      Object.assign(new Error('too big'), { type: 'StripeInvalidRequestError', statusCode: 400 }),
    );
    const { sources, staffEvidence } = await gatherEvidence(
      { db: fakeDb(docs()), stripe, storage: storage() },
      record({
        staffEvidence: [
          { storagePath: 'houses/house_1/dispute-evidence/dp_1/big.pdf', kind: 'other' },
        ],
      }),
    );
    expect(sources.staffFiles).toEqual([]);
    expect(staffEvidence[0]).toMatchObject({ rejected: 'stripe_refused' });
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
});
