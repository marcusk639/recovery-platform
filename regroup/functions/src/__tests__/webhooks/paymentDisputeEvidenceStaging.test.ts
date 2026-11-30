// Staging the dispute evidence from the webhook (disputes PR 3): best effort.
// The hourly evidence job stages it anyway if this fails, so a staging error
// never fails the money and notice steps.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
// The notifier is injected; the real one loads the Firestore app at import.
jest.mock('../../util/notifications', () => ({ sendFcmToHouseAdmins: jest.fn() }));
const mockRecord = jest.fn((..._a: any[]) => Promise.resolve<string>('due'));
const mockMarkSent = jest.fn((..._a: any[]) => Promise.resolve());
const mockReleaseClaim = jest.fn((..._a: any[]) => Promise.resolve());
const mockStoredStatus = jest.fn((..._a: any[]) => Promise.resolve<string | null>(null));
jest.mock('../../webhooks/paymentDisputeRecord', () => ({
  recordDisputeStage: (...a: any[]) => mockRecord(...a),
  markNoticeSent: (...a: any[]) => mockMarkSent(...a),
  releaseNoticeClaim: (...a: any[]) => mockReleaseClaim(...a),
  storedDisputeStatus: (...a: any[]) => mockStoredStatus(...a),
  CLOSED_STATUSES: new Set(['won', 'lost', 'warning_closed', 'prevented']),
}));
const mockRestoreRent = jest.fn((..._a: any[]) => Promise.resolve(0));
const mockUndoRent = jest.fn((..._a: any[]) => Promise.resolve(0));
const mockRestoredFor = jest.fn((..._a: any[]) => Promise.resolve(0));
jest.mock('../../webhooks/disputeRentRestore', () => ({
  restoreDisputedRent: (...a: any[]) => mockRestoreRent(...a),
  undoDisputedRent: (...a: any[]) => mockUndoRent(...a),
  rentRestoredFor: (...a: any[]) => mockRestoredFor(...a),
}));

import { logger } from 'firebase-functions';
import { handlePaymentDisputeEvent, STAGE_WAIT_MS } from '../../webhooks/paymentDisputeEvents';
import { ctx, db, dispute, fakeStripe } from './paymentDisputeFakes';

beforeEach(() => {
  mockRecord.mockReset().mockResolvedValue('due');
  mockMarkSent.mockReset().mockResolvedValue(undefined);
  mockReleaseClaim.mockReset().mockResolvedValue(undefined);
  mockStoredStatus.mockReset().mockResolvedValue(null);
  mockRestoreRent.mockReset().mockResolvedValue(0);
  mockUndoRent.mockReset().mockResolvedValue(0);
  mockRestoredFor.mockReset().mockResolvedValue(0);
});

const deliver = jest.fn(async (..._a: any[]) => ({ outcome: 'sent' as const, sent: 1 }));

async function handle(
  event: 'created' | 'funds_withdrawn' | 'closed',
  status: string,
  stageEvidence: jest.Mock,
  chargeExtra: Record<string, unknown> = {},
) {
  const { stripe } = fakeStripe(chargeExtra);
  (stripe as any).__state.payload = dispute(status);
  await handlePaymentDisputeEvent(event, dispute(status), {
    stripe,
    db,
    ctx,
    notify: deliver,
    stageEvidence,
  });
}

describe('handlePaymentDisputeEvent: staging the evidence', () => {
  it.each(['created', 'funds_withdrawn'] as const)('stages it on %s', async (event) => {
    const stage = jest.fn().mockResolvedValue('staged');
    await handle(event, 'needs_response', stage);
    expect(stage).toHaveBeenCalledWith('dp_1');
  });

  it('does not stage on the close (nothing left to answer)', async () => {
    const stage = jest.fn();
    await handle('closed', 'lost', stage);
    expect(stage).not.toHaveBeenCalled();
  });

  it('does not stage a dispute that is not rent', async () => {
    const stage = jest.fn();
    await handle('created', 'needs_response', stage, {
      transfer: null,
      metadata: {},
      application_fee_amount: null,
    });
    expect(stage).not.toHaveBeenCalled();
  });

  it('a staging failure is logged and the event still succeeds, notice included', async () => {
    const stage = jest
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('boom'), { type: 'StripeAPIError', code: 'api_error' }),
      );
    deliver.mockClear();

    await expect(handle('created', 'needs_response', stage)).resolves.toBeUndefined();

    expect(deliver).toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith('dispute_evidence.stage_failed', {
      disputeId: 'dp_1',
      error: 'StripeAPIError:api_error',
    });
  });

  it('stages only after the notice went out, so a slow Stripe call never holds it up', async () => {
    const stage = jest.fn().mockResolvedValue('staged');
    deliver.mockClear();
    await handle('created', 'needs_response', stage);
    expect(deliver.mock.invocationCallOrder[0]).toBeLessThan(stage.mock.invocationCallOrder[0]);
  });

  it('stops waiting for a staging call that hangs, and still succeeds', async () => {
    jest.useFakeTimers();
    try {
      const stage = jest.fn(() => new Promise(() => undefined));
      const done = handle('created', 'needs_response', stage);
      await jest.advanceTimersByTimeAsync(STAGE_WAIT_MS + 1);
      await expect(done).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalledWith('dispute_evidence.stage_slow', {
        disputeId: 'dp_1',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('skips staging when the notice step fails (the hourly job stages it)', async () => {
    const stage = jest.fn();
    mockRecord.mockResolvedValue('held');
    await expect(handle('created', 'needs_response', stage)).rejects.toThrow(/held/);
    expect(stage).not.toHaveBeenCalled();
  });
});
