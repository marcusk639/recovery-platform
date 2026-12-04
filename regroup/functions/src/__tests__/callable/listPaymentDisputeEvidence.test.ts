// listPaymentDisputeEvidence: what the Payment Dashboard shows house money
// staff about the house's rent disputes still awaiting Regroup's answer
// (disputes PR 3b). paymentDisputes is server-only, so this is staff's only
// read of it: kinds and states, never paths, file names or the resident.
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

import { listPaymentDisputeEvidence } from '../../callable/paymentDisputeEvidence';
import { fileKey } from '../../disputes/evidenceSources';
import { DAY, FOLDER, NOW, resetFakes, store, ts, writes } from './helpers/disputeEvidenceFakes';

const call = (uid: string | null, data: unknown, token: object = {}) =>
  (listPaymentDisputeEvidence as any)({ auth: uid ? { uid, token } : undefined, data });
const list = (uid: string, houseId = 'h1') => call(uid, { houseId });

beforeEach(resetFakes);

describe('listPaymentDisputeEvidence: who may read', () => {
  it('refuses a signed-out caller', async () => {
    await expect(call(null, { houseId: 'h1' })).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it("refuses a peer leader, a resident, another house's owner and a stranger", async () => {
    for (const uid of ['peer', 'res', 'otherOwner', 'stranger']) {
      await expect(list(uid)).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });

  it('answers not-found for a house that does not exist, and rejects a bad id', async () => {
    await expect(list('owner', 'h9')).rejects.toMatchObject({ code: 'not-found' });
    await expect(list('owner', 'a/b')).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('lets the demo account read, as every read (it holds no money role in a real house)', async () => {
    await expect(call('owner', { houseId: 'h1' }, { demo: true })).resolves.toBeDefined();
  });
});

describe('listPaymentDisputeEvidence: what it returns', () => {
  it("lists only the house's rent disputes awaiting an answer", async () => {
    const base = store['paymentDisputes/du_1'];
    store['paymentDisputes/du_done'] = { ...base, evidenceState: 'submitted' };
    store['paymentDisputes/du_sub'] = { ...base, isRent: false, evidenceState: 'manual' };
    store['paymentDisputes/du_odd'] = { ...base, isRent: false };
    store['paymentDisputes/du_won'] = { ...base, status: 'won' };
    store['paymentDisputes/du_h2'] = { ...base, houseId: 'h2' };
    const { disputes } = await list('manager');
    expect(disputes.map((d: { disputeId: string }) => d.disputeId)).toEqual(['du_1']);
    expect(writes).toEqual([]);
  });

  it('gives the deadline, when Regroup answers, and each file as kind and state', async () => {
    store['paymentDisputes/du_1'] = {
      ...store['paymentDisputes/du_1'],
      staffEvidence: [
        { storagePath: `${FOLDER}lease-a1.pdf`, kind: 'lease', sizeBytes: 1_000_000 },
        { storagePath: `${FOLDER}communication-b2.png`, kind: 'communication', sizeBytes: 500 },
        { storagePath: `${FOLDER}other-c3.jpg`, kind: 'other', sizeBytes: 500 },
        { storagePath: 42, kind: 'lease' },
      ],
      staffEvidenceFiles: {
        [fileKey(`${FOLDER}lease-a1.pdf`)]: { stripeFileId: 'file_1' },
        [fileKey(`${FOLDER}communication-b2.png`)]: { rejected: 'stripe_refused' },
      },
    };
    const { disputes } = await list('owner');
    expect(disputes).toEqual([
      {
        disputeId: 'du_1',
        paymentId: 'pi_1',
        amountCents: 100000,
        dueByMs: NOW + 10 * DAY,
        // 5 days after the window opened comes before 72 hours before the deadline.
        answerAtMs: NOW + 5 * DAY,
        attached: [
          { kind: 'lease', status: 'uploaded' },
          { kind: 'communication', status: 'notSent' },
          { kind: 'other', status: 'waiting' },
        ],
        openKinds: [],
        remainingBytes: 3_499_000,
      },
    ]);
    expect(JSON.stringify(disputes)).not.toContain('dispute-evidence');
  });

  it('offers no kinds once Regroup is about to send its answer', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 5 * DAY - 60 * 1000);
    const { disputes } = await list('owner');
    expect(disputes[0].openKinds).toEqual([]);
  });

  it('answers 72 hours before a near deadline', async () => {
    store['paymentDisputes/du_1'] = {
      ...store['paymentDisputes/du_1'],
      dueBy: ts(NOW + 4 * DAY),
    };
    const { disputes } = await list('owner');
    expect(disputes[0].answerAtMs).toBe(NOW + DAY);
  });
});
