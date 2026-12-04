// attachPaymentDisputeEvidence: house money staff attach a file they uploaded
// to a rent dispute's folder (disputes PR 3b). It appends { storagePath, kind }
// to paymentDisputes/{id}.staffEvidence, which the evidence job reads
// (disputes/evidenceSources.ts). Who may, which disputes, which files, limits.
jest.mock('firebase-functions/v2/https', () => ({
  onCall: (_optsOrHandler: any, handler?: Function) =>
    typeof _optsOrHandler === 'function' ? _optsOrHandler : handler,
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string,
      public details?: unknown,
    ) {
      super(message);
    }
  },
}));
jest.mock('firebase-functions', () =>
  jest.requireActual('./helpers/disputeEvidenceFakes').loggerMock(),
);
jest.mock('firebase-admin', () => jest.requireActual('./helpers/disputeEvidenceFakes').adminMock());
jest.mock('../../util/houseRoleStore', () =>
  jest.requireActual('./helpers/disputeEvidenceFakes').roleStoreMock(),
);

import { attachPaymentDisputeEvidence } from '../../callable/paymentDisputeEvidence';
import {
  DAY,
  FOLDER,
  NOW,
  logs,
  objects,
  resetFakes,
  storageCalls,
  store,
  writes,
} from './helpers/disputeEvidenceFakes';

const LEASE = `${FOLDER}lease-a1.pdf`;
const call = (uid: string | null, data: unknown, token: object = {}) =>
  (attachPaymentDisputeEvidence as any)({ auth: uid ? { uid, token } : undefined, data });
const attach = (uid: string, extra: object = {}) =>
  call(uid, { disputeId: 'du_1', storagePath: LEASE, kind: 'lease', ...extra });
const record = () => store['paymentDisputes/du_1'];

beforeEach(resetFakes);

describe('attachPaymentDisputeEvidence: who may attach', () => {
  it('refuses a signed-out caller', async () => {
    await expect(
      call(null, { disputeId: 'du_1', storagePath: LEASE, kind: 'lease' }),
    ).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(writes).toEqual([]);
  });

  it('refuses the demo account before anything else', async () => {
    await expect(
      call('owner', { disputeId: 'du_1', storagePath: LEASE, kind: 'lease' }, { demo: true }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(writes).toEqual([]);
    expect(storageCalls).toEqual([]);
  });

  it("refuses a peer leader, a resident, another house's owner and a stranger", async () => {
    for (const uid of ['peer', 'res', 'otherOwner', 'stranger']) {
      await expect(attach(uid)).rejects.toMatchObject({ code: 'permission-denied' });
    }
    expect(writes).toEqual([]);
    expect(storageCalls).toEqual([]);
  });

  it('answers not-found for an unknown dispute, one with no house, or a missing house', async () => {
    store['paymentDisputes/du_nohouse'] = { ...record(), houseId: null };
    store['paymentDisputes/du_gone'] = { ...record(), houseId: 'h9' };
    for (const disputeId of ['du_missing', 'du_nohouse', 'du_gone']) {
      await expect(attach('owner', { disputeId })).rejects.toMatchObject({ code: 'not-found' });
    }
    expect(writes).toEqual([]);
  });

  it('rejects malformed input', async () => {
    for (const bad of [
      { kind: 'receipt' },
      { disputeId: '../du_1' },
      { storagePath: '' },
      { storagePath: 'x'.repeat(600) },
    ]) {
      await expect(attach('owner', bad)).rejects.toMatchObject({ code: 'invalid-argument' });
    }
    expect(writes).toEqual([]);
  });
});

describe('attachPaymentDisputeEvidence: which disputes', () => {
  it.each([
    ['a dispute that is not rent', { isRent: false, evidenceState: 'manual' }],
    ['a record with no isRent', { isRent: undefined }],
    ['one already answered', { evidenceState: 'submitted' }],
    ['one closed', { evidenceState: 'closed', status: 'lost' }],
    ['an ACH reversal', { evidenceState: 'notContestable' }],
    ['a decided one still marked pending', { status: 'won' }],
  ])('refuses %s, naming support', async (_label, patch) => {
    store['paymentDisputes/du_1'] = { ...record(), ...patch };
    await expect(attach('owner')).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'not-awaiting-evidence', supportEmail: 'admin@regroup-app.com' },
    });
    expect(writes).toEqual([]);
    // Refused before Storage is read at all.
    expect(storageCalls).toEqual([]);
  });
});

describe('attachPaymentDisputeEvidence: which files', () => {
  it('refuses a path outside this dispute folder, or nested inside it', async () => {
    for (const storagePath of [
      'houses/h1/documents/lease.pdf',
      'houses/h1/dispute-evidence/du_2/lease.pdf',
      'houses/h2/dispute-evidence/du_1/lease.pdf',
      `${FOLDER}nested/lease.pdf`,
      `${FOLDER}..`,
      FOLDER,
    ]) {
      await expect(attach('owner', { storagePath })).rejects.toMatchObject({
        code: 'invalid-argument',
      });
    }
    expect(storageCalls).toEqual([]);
    expect(writes).toEqual([]);
  });

  it("refuses a name that isn't the app's {kind}-{id}.{ext} for its kind and type", async () => {
    objects[`${FOLDER}Smith lease.pdf`] = { size: 10, contentType: 'application/pdf' };
    objects[`${FOLDER}lease-d4.png`] = { size: 10, contentType: 'application/pdf' };
    for (const [storagePath, kind] of [
      [`${FOLDER}Smith lease.pdf`, 'lease'],
      [`${FOLDER}lease-d4.png`, 'lease'],
      [`${FOLDER}lease-a1.pdf`, 'other'],
    ]) {
      await expect(attach('owner', { storagePath, kind })).rejects.toMatchObject({
        code: 'invalid-argument',
      });
    }
    expect(writes).toEqual([]);
  });

  it("answers not-found when the file isn't in Storage", async () => {
    await expect(attach('owner', { storagePath: `${FOLDER}lease-zz.pdf` })).rejects.toMatchObject({
      code: 'not-found',
    });
    expect(writes).toEqual([]);
  });

  it('refuses a file of another type, or one over 4.5 MB, by what Storage holds', async () => {
    objects[`${FOLDER}lease-x.heic`] = { size: 100, contentType: 'image/heic' };
    objects[`${FOLDER}lease-big.pdf`] = { size: 4_500_001, contentType: 'application/pdf' };
    await expect(attach('owner', { storagePath: `${FOLDER}lease-x.heic` })).rejects.toMatchObject({
      code: 'invalid-argument',
      message: 'Attach a PDF, JPEG or PNG file.',
    });
    await expect(attach('owner', { storagePath: `${FOLDER}lease-big.pdf` })).rejects.toMatchObject({
      code: 'invalid-argument',
      message: 'The file must be 4.5 MB or smaller.',
    });
    expect(writes).toEqual([]);
  });
});

describe('attachPaymentDisputeEvidence: the write', () => {
  it('appends exactly one entry for the owner, and returns the summary', async () => {
    const result = await attach('owner');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ op: 'update', path: 'paymentDisputes/du_1' });
    expect(record().staffEvidence).toEqual([
      {
        storagePath: LEASE,
        kind: 'lease',
        sizeBytes: 1_000_000,
        contentType: 'application/pdf',
        addedBy: 'owner',
        addedAt: expect.anything(),
      },
    ]);
    expect(result).toMatchObject({
      added: true,
      dispute: {
        disputeId: 'du_1',
        attached: [{ kind: 'lease', status: 'waiting' }],
        openKinds: ['communication', 'other'],
        remainingBytes: 3_500_000,
      },
    });
  });

  it('lets a manager attach (house-roles tier)', async () => {
    await expect(attach('manager')).resolves.toMatchObject({ added: true });
    expect(record().staffEvidence).toHaveLength(1);
  });

  it('does not duplicate a replayed attach', async () => {
    await attach('owner');
    await expect(attach('owner')).resolves.toMatchObject({ added: false });
    // Once the answer is being sent, a retry still gets its answer.
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 6 * DAY);
    await expect(attach('manager')).resolves.toMatchObject({ added: false });
    expect(record().staffEvidence).toHaveLength(1);
    expect(writes).toHaveLength(1);
  });

  it('keeps entries already there, malformed ones included, and never touches staffEvidenceFiles', async () => {
    store['paymentDisputes/du_1'] = {
      ...record(),
      staffEvidence: ['junk'],
      staffEvidenceFiles: { k: { stripeFileId: 'file_1' } },
    };
    await attach('owner');
    expect(record().staffEvidence).toEqual(['junk', expect.objectContaining({ kind: 'lease' })]);
    expect(writes[0].data).not.toHaveProperty('staffEvidenceFiles');
  });

  it('takes one file of each kind, and refuses a second of the same kind', async () => {
    objects[`${FOLDER}lease-second.pdf`] = { size: 10, contentType: 'application/pdf' };
    await attach('owner');
    await expect(
      attach('owner', { storagePath: `${FOLDER}lease-second.pdf` }),
    ).rejects.toMatchObject({ code: 'failed-precondition', details: { reason: 'kind-attached' } });
    expect(record().staffEvidence).toHaveLength(1);
  });

  it('refuses a file that would take the files together over 4.5 MB', async () => {
    objects[`${FOLDER}other-big.pdf`] = { size: 1_500_001, contentType: 'application/pdf' };
    await attach('owner');
    await attach('owner', { storagePath: `${FOLDER}communication-b2.png`, kind: 'communication' });
    await expect(
      attach('owner', { storagePath: `${FOLDER}other-big.pdf`, kind: 'other' }),
    ).rejects.toMatchObject({ code: 'failed-precondition', details: { reason: 'too-large' } });
    await expect(
      attach('owner', { storagePath: `${FOLDER}other-c3.jpg`, kind: 'other' }),
    ).resolves.toMatchObject({ added: true, dispute: { remainingBytes: 100_000, openKinds: [] } });
    expect(record().staffEvidence).toHaveLength(3);
  });

  it('stops taking files 5 minutes before the job may submit the answer', async () => {
    // The window opened at NOW, so the job may submit from NOW + 5 days.
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 5 * DAY - 6 * 60 * 1000);
    await expect(attach('owner')).resolves.toMatchObject({ added: true });
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 5 * DAY - 4 * 60 * 1000);
    await expect(
      attach('owner', { storagePath: `${FOLDER}other-c3.jpg`, kind: 'other' }),
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'answer-in-progress' },
    });
    expect(record().staffEvidence).toHaveLength(1);
  });

  it('refuses when no answer time is known (the job treats it as due)', async () => {
    store['paymentDisputes/du_1'] = {
      ...record(),
      dueBy: null,
      evidenceWindowStartAt: null,
      createdAt: null,
    };
    await expect(attach('owner')).rejects.toMatchObject({
      details: { reason: 'answer-in-progress' },
    });
  });

  it('caps the files at three, counting malformed entries', async () => {
    store['paymentDisputes/du_1'] = { ...record(), staffEvidence: ['a', 'b', 'c'] };
    await expect(attach('owner')).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'too-many' },
    });
  });

  it('re-checks the dispute inside the transaction', async () => {
    // Answered between the first read and the transaction: the job won the race.
    let reads = 0;
    const original = store['paymentDisputes/du_1'];
    Object.defineProperty(store, 'paymentDisputes/du_1', {
      configurable: true,
      enumerable: true,
      get: () => (++reads > 1 ? { ...original, evidenceState: 'submitted' } : original),
      set: () => undefined,
    });
    await expect(attach('owner')).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'not-awaiting-evidence' },
    });
    expect(writes).toEqual([]);
  });

  it("re-checks the dispute's house inside the transaction", async () => {
    let reads = 0;
    const original = store['paymentDisputes/du_1'];
    Object.defineProperty(store, 'paymentDisputes/du_1', {
      configurable: true,
      enumerable: true,
      get: () => (++reads > 1 ? { ...original, houseId: 'h2' } : original),
      set: () => undefined,
    });
    await expect(attach('owner')).rejects.toMatchObject({
      details: { reason: 'not-awaiting-evidence' },
    });
    expect(writes).toEqual([]);
  });

  it('logs ids and the kind only, never the path or file name', async () => {
    await attach('manager');
    const text = JSON.stringify(logs);
    expect(text).toContain('du_1');
    expect(text).not.toContain('lease-a1');
    expect(text).not.toContain('dispute-evidence');
  });
});
