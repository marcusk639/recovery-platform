// src/__tests__/users/pushTokenClaims.test.ts
//
// M8 backstop. An FCM token belongs to one app install, so it should be on
// one users doc: whoever registered it last on that device. Logout takes it
// off the leaving user and deletes it at FCM, but offline neither lands, the
// token stays valid and the next person to sign in on the phone registers
// the same token. claimPushTokens takes it off the other users docs then,
// deciding from the docs as they are now, since events can be late or out
// of order.

import { logger } from 'firebase-functions';
import { Timestamp } from 'firebase-admin/firestore';
import { FakeFirestore, asFirestore } from '../activities/fakeFirestore';
import {
  addedPushTokens,
  claimPushTokens,
  MAX_TOKENS_PER_EVENT,
} from '../../users/pushTokenClaims';

let db: FakeFirestore;
const T0 = Date.parse('2026-12-01T10:00:00Z');
const claim = (uid: string, tokens: string[], atMs = T0) =>
  claimPushTokens(asFirestore(db), uid, tokens, atMs);
const tokensOf = (uid: string) => db.read('users', uid)?.messagingToken;
const stamp = (ms: number) => Timestamp.fromMillis(ms);
/** Seeds users/{uid} as last written at atMs. */
const user = (uid: string, messagingToken: unknown, atMs = T0 - 60_000) => {
  db.seed('users', uid, { messagingToken });
  db.updateTimes.set(`users/${uid}`, atMs);
};

beforeEach(() => {
  db = new FakeFirestore();
  db.writeTimeMs = T0 + 120_000; // the trigger runs after the events it handles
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
    expect(
      addedPushTokens({ messagingToken: ['a'] }, { messagingToken: ['a'], name: 'x' }),
    ).toEqual([]);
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
    user('A', ['shared', 'a-tablet']);
    user('anon', ['shared']);
    user('B', ['shared'], T0);
    user('C', ['c-phone']);

    await claim('B', ['shared']);

    expect(tokensOf('A')).toEqual(['a-tablet']);
    expect(tokensOf('anon')).toEqual([]);
    expect(tokensOf('B')).toEqual(['shared']);
    expect(tokensOf('C')).toEqual(['c-phone']);
  });

  it('is idempotent: a redelivered event writes nothing more', async () => {
    user('A', ['shared', 'a-tablet']);
    user('B', ['shared'], T0);

    await claim('B', ['shared']);
    const writes = db.writes.length;
    await claim('B', ['shared']);

    expect(tokensOf('A')).toEqual(['a-tablet']);
    expect(db.writes.length).toBe(writes);
  });

  it('does nothing when the claiming doc no longer holds the token (logged out since)', async () => {
    // A's registration event arrives late: A has logged out (token removed)
    // and B registered the token since.
    user('A', []);
    user('B', ['shared'], T0 + 60_000);

    await claim('A', ['shared'], T0);

    expect(tokensOf('B')).toEqual(['shared']);
    expect(db.writes).toEqual([]);
    expect(logger.info).toHaveBeenCalledWith('push_token_claim.not_held', { uid: 'A' });
  });

  it('leaves a holder written after this event, so a late event never takes a newer registration', async () => {
    // A registered at T0 and still holds the token (its offline logout never
    // landed); B registered at T0+60s. A's event runs late, before B's.
    user('A', ['shared'], T0);
    user('B', ['shared'], T0 + 60_000);

    await claim('A', ['shared'], T0);
    expect(tokensOf('B')).toEqual(['shared']);
    expect(logger.warn).toHaveBeenCalledWith('push_token_claim.kept_newer', {
      uid: 'A',
      keptNewer: ['B'],
    });

    // Then B's event takes it off A: only the newer registration keeps it.
    await claim('B', ['shared'], T0 + 60_000);
    expect(tokensOf('A')).toEqual([]);
    expect(tokensOf('B')).toEqual(['shared']);
  });

  it('ends with the later registration holding the token in either processing order', async () => {
    for (const order of [
      ['B', 'A'],
      ['A', 'B'],
    ]) {
      db = new FakeFirestore();
      db.writeTimeMs = T0 + 120_000;
      user('B', ['shared'], T0); // B registered first
      user('A', ['shared'], T0 + 5000); // A signed back in on the phone later
      const at: Record<string, number> = { B: T0, A: T0 + 5000 };
      for (const uid of order) await claim(uid, ['shared'], at[uid]);

      expect({ order, A: tokensOf('A'), B: tokensOf('B') }).toEqual({
        order,
        A: ['shared'],
        B: [],
      });
    }
  });

  it('strips a holder whose doc had an unrelated write after the event (its stamp is older)', async () => {
    // A's token was stamped at T0-60s; A then edited their profile after B
    // registered, which moved updateTime but not the stamp.
    user('A', ['shared'], T0 + 30_000);
    db.seed('users', 'A', {
      messagingToken: ['shared'],
      messagingTokenAddedAt: stamp(T0 - 60_000),
    });
    user('B', ['shared'], T0);

    await claim('B', ['shared']);

    expect(tokensOf('A')).toEqual([]);
  });

  it('keeps the token on a holder whose stamp is later than the event, and warns', async () => {
    db.seed('users', 'A', { messagingToken: ['shared'], messagingTokenAddedAt: stamp(T0 + 5000) });
    user('B', ['shared'], T0);

    await claim('B', ['shared']);

    expect(tokensOf('A')).toEqual(['shared']);
    expect(logger.warn).toHaveBeenCalledWith('push_token_claim.kept_newer', {
      uid: 'B',
      keptNewer: ['A'],
    });
  });

  it('takes every token of one write off a holder that has several of them', async () => {
    // Stripping the first token rewrites the holder; the second must still go.
    user('A', ['t1', 't2', 'a-tablet']);
    user('B', ['t1', 't2'], T0);

    await claim('B', ['t1', 't2']);

    expect(tokensOf('A')).toEqual(['a-tablet']);
  });

  it('handles at most MAX_TOKENS_PER_EVENT tokens from one write', async () => {
    const many = Array.from({ length: MAX_TOKENS_PER_EVENT + 3 }, (_, i) => `t${i}`);
    user('B', many, T0);
    user('A', many);

    await claim('B', many);

    expect(tokensOf('A')).toEqual(many.slice(MAX_TOKENS_PER_EVENT));
    expect(logger.warn).toHaveBeenCalledWith(
      'push_token_claim.truncated',
      expect.objectContaining({ uid: 'B', added: MAX_TOKENS_PER_EVENT + 3 }),
    );
  });

  it('logs ids and counts only, never a token', async () => {
    user('A', ['secret-token']);
    user('B', ['secret-token'], T0);

    await claim('B', ['secret-token']);

    expect(logger.info).toHaveBeenCalledWith('push_token_claim.released', {
      uid: 'B',
      releasedFrom: ['A'],
    });
    const logged = JSON.stringify([
      (logger.info as jest.Mock).mock.calls,
      (logger.warn as jest.Mock).mock.calls,
      (logger.error as jest.Mock).mock.calls,
    ]);
    expect(logged).not.toContain('secret-token');
  });

  it('propagates a failed transaction so the event retries', async () => {
    user('A', ['shared']);
    user('B', ['shared'], T0);
    db.failTransactions = 1;

    await expect(claim('B', ['shared'])).rejects.toThrow('unavailable');
    expect(tokensOf('A')).toEqual(['shared']);
  });
});
