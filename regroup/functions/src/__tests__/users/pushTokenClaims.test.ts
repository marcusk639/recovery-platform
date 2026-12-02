// src/__tests__/users/pushTokenClaims.test.ts
//
// M8 backstop. An FCM token belongs to one app install, so it should be on
// one users doc: whoever registered it last on that device. Logout takes it
// off the leaving user and deletes it at FCM, but offline neither lands, the
// token stays valid and the next person to sign in on the phone registers
// the same token. claimPushTokens takes it off every other users doc then.

import { logger } from 'firebase-functions';
import { FakeFirestore, asFirestore } from '../activities/fakeFirestore';
import {
  addedPushTokens,
  claimPushTokens,
  MAX_TOKENS_PER_EVENT,
  pushTokenClaimId,
} from '../../users/pushTokenClaims';

let db: FakeFirestore;
const T0 = Date.parse('2026-12-01T10:00:00Z');
const claim = (uid: string, tokens: string[], atMs = T0) =>
  claimPushTokens(asFirestore(db), uid, tokens, atMs);
const tokensOf = (uid: string) => db.read('users', uid)?.messagingToken;

beforeEach(() => {
  db = new FakeFirestore();
  for (const level of ['info', 'warn', 'error'] as const) {
    jest.spyOn(logger, level).mockImplementation(() => undefined);
  }
});

afterEach(() => jest.restoreAllMocks());

describe('addedPushTokens', () => {
  it('lists the tokens the write added', () => {
    expect(addedPushTokens({ messagingToken: ['a'] }, { messagingToken: ['a', 'b'] })).toEqual([
      'b',
    ]);
    expect(addedPushTokens(undefined, { messagingToken: ['a'] })).toEqual(['a']);
  });

  it('lists nothing for a removal, an unchanged list, a delete or no list', () => {
    expect(addedPushTokens({ messagingToken: ['a', 'b'] }, { messagingToken: ['a'] })).toEqual([]);
    expect(addedPushTokens({ messagingToken: ['a'] }, { messagingToken: ['a'], name: 'x' })).toEqual(
      [],
    );
    expect(addedPushTokens({ messagingToken: ['a'] }, undefined)).toEqual([]);
    expect(addedPushTokens({}, { firstName: 'x' })).toEqual([]);
  });

  it('ignores anything that is not a non-empty string, and repeats', () => {
    expect(
      addedPushTokens(undefined, { messagingToken: ['a', '', 7, null, 'a', { t: 1 }] }),
    ).toEqual(['a']);
    expect(addedPushTokens(undefined, { messagingToken: 'not-a-list' })).toEqual([]);
  });
});

describe('claimPushTokens', () => {
  it('takes the token off every other users doc and leaves their other tokens', async () => {
    db.seed('users', 'A', { messagingToken: ['shared', 'a-tablet'] });
    db.seed('users', 'anon', { messagingToken: ['shared'] });
    db.seed('users', 'B', { messagingToken: ['shared'] });
    db.seed('users', 'C', { messagingToken: ['c-phone'] });

    await claim('B', ['shared']);

    expect(tokensOf('A')).toEqual(['a-tablet']);
    expect(tokensOf('anon')).toEqual([]);
    expect(tokensOf('B')).toEqual(['shared']);
    expect(tokensOf('C')).toEqual(['c-phone']);
  });

  it('records who claimed it, keyed by a hash of the token, never the token', async () => {
    db.seed('users', 'B', { messagingToken: ['shared'] });

    await claim('B', ['shared']);

    const id = pushTokenClaimId('shared');
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    const record = db.read('pushTokenClaims', id)!;
    expect(record).toMatchObject({ uid: 'B', claimedAtMs: T0 });
    expect(JSON.stringify(record)).not.toContain('shared');
    expect(record.expireAt).toBeInstanceOf(Date);
  });

  it('is idempotent: a redelivered event changes nothing more', async () => {
    db.seed('users', 'A', { messagingToken: ['shared', 'a-tablet'] });
    db.seed('users', 'B', { messagingToken: ['shared'] });

    await claim('B', ['shared']);
    const writes = db.writes.length;
    await claim('B', ['shared']);

    expect(tokensOf('A')).toEqual(['a-tablet']);
    expect(tokensOf('B')).toEqual(['shared']);
    // Only the claim record is rewritten; no user doc is touched again.
    expect(db.writes.slice(writes).map((w) => w.collection)).toEqual(['pushTokenClaims']);
  });

  it('leaves the token with a later registration when an older event arrives late', async () => {
    // B registered at T0, A signed back in on the phone at T0+5s; A's event
    // was processed first, so it already took the token off B.
    db.seed('users', 'A', { messagingToken: ['shared'] });
    db.seed('users', 'B', { messagingToken: ['shared'] });
    await claim('A', ['shared'], T0 + 5000);
    expect(tokensOf('B')).toEqual([]);

    await claim('B', ['shared'], T0);

    expect(tokensOf('A')).toEqual(['shared']);
    expect(db.read('pushTokenClaims', pushTokenClaimId('shared'))).toMatchObject({ uid: 'A' });
    expect(logger.info).toHaveBeenCalledWith(
      'push_token_claim.superseded',
      expect.objectContaining({ uid: 'B' }),
    );
  });

  it('handles at most MAX_TOKENS_PER_EVENT tokens from one write', async () => {
    const many = Array.from({ length: MAX_TOKENS_PER_EVENT + 5 }, (_, i) => `t${i}`);
    db.seed('users', 'B', { messagingToken: many });

    await claim('B', many);

    const claims = db.collections.get('pushTokenClaims')!;
    expect(claims.size).toBe(MAX_TOKENS_PER_EVENT);
    expect(logger.warn).toHaveBeenCalledWith(
      'push_token_claim.truncated',
      expect.objectContaining({ uid: 'B', added: MAX_TOKENS_PER_EVENT + 5 }),
    );
  });

  it('logs ids and counts only, never a token', async () => {
    db.seed('users', 'A', { messagingToken: ['secret-token'] });
    db.seed('users', 'B', { messagingToken: ['secret-token'] });

    await claim('B', ['secret-token']);

    const logged = JSON.stringify([
      (logger.info as jest.Mock).mock.calls,
      (logger.warn as jest.Mock).mock.calls,
      (logger.error as jest.Mock).mock.calls,
    ]);
    expect(logger.info).toHaveBeenCalledWith('push_token_claim.released', {
      uid: 'B',
      releasedFrom: ['A'],
    });
    expect(logged).not.toContain('secret-token');
    expect(logged).not.toContain(pushTokenClaimId('secret-token'));
  });

  it('propagates a failed transaction so the event retries', async () => {
    db.seed('users', 'A', { messagingToken: ['shared'] });
    db.seed('users', 'B', { messagingToken: ['shared'] });
    db.failTransactions = 1;

    await expect(claim('B', ['shared'])).rejects.toThrow('unavailable');
    expect(tokensOf('A')).toEqual(['shared']);
  });
});
