// src/__tests__/triggers/pushTokenClaim.test.ts
//
// Wiring of onUserPushTokenClaim: every users/{userId} write hands the tokens
// it added to claimPushTokens (covered in __tests__/users/pushTokenClaims.test.ts)
// with the event's time, and it retries, up to the RETRY_CUTOFF_MS age cutoff.

jest.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: jest.fn((options: unknown, handler: unknown) => ({ options, handler })),
}));
jest.mock('../../api/firestore', () => ({ ratsFirestore: { name: 'rats-db' } }));
jest.mock('../../users/pushTokenClaims', () => ({
  ...jest.requireActual('../../users/pushTokenClaims'),
  claimPushTokens: jest.fn(async () => undefined),
}));

import { logger } from 'firebase-functions';
import { onUserPushTokenClaim } from '../../triggers/firestore/pushTokenClaim';
import { claimPushTokens } from '../../users/pushTokenClaims';

const trigger = onUserPushTokenClaim as unknown as {
  options: { document: string; retry: boolean };
  handler: (event: unknown) => Promise<void>;
};
const snap = (data: Record<string, unknown> | undefined) => ({ data: () => data });
const claimMock = claimPushTokens as jest.Mock;

beforeEach(() => claimMock.mockClear());

describe('onUserPushTokenClaim', () => {
  it('listens on users/{userId} writes and retries on failure', () => {
    expect(trigger.options).toEqual({ document: 'users/{userId}', retry: true });
  });

  it('claims the tokens a write added, at the event time, and propagates a failure', async () => {
    const time = new Date().toISOString();
    await trigger.handler({
      time,
      params: { userId: 'B' },
      data: {
        before: snap({ messagingToken: ['old'] }),
        after: snap({ messagingToken: ['old', 'new'] }),
      },
    });
    expect(claimMock).toHaveBeenCalledWith({ name: 'rats-db' }, 'B', ['new'], Date.parse(time));

    claimMock.mockRejectedValueOnce(new Error('aborted'));
    await expect(
      trigger.handler({
        time,
        params: { userId: 'B' },
        data: { before: snap({}), after: snap({ messagingToken: ['new'] }) },
      }),
    ).rejects.toThrow('aborted');
  });

  it('does nothing when the write added no token', async () => {
    await trigger.handler({
      time: new Date().toISOString(),
      params: { userId: 'B' },
      data: { before: snap({ messagingToken: ['a'] }), after: snap({ messagingToken: [] }) },
    });
    await trigger.handler({
      time: new Date().toISOString(),
      params: { userId: 'B' },
      data: { before: snap({ messagingToken: ['a'] }), after: undefined },
    });
    expect(claimMock).not.toHaveBeenCalled();
  });

  it('skips an event with no time rather than guess one', async () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    await trigger.handler({
      params: { userId: 'B' },
      data: { before: snap({}), after: snap({ messagingToken: ['new'] }) },
    });
    expect(claimMock).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith('push_token_claim.no_event_time', { uid: 'B' });
    error.mockRestore();
  });

  it('stops retrying an event older than RETRY_CUTOFF_MS', async () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    await trigger.handler({
      time: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString(),
      params: { userId: 'B' },
      data: { before: snap({}), after: snap({ messagingToken: ['new'] }) },
    });
    expect(claimMock).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith(
      'push_token_claim.stale_event',
      expect.objectContaining({ uid: 'B' }),
    );
    error.mockRestore();
  });
});
