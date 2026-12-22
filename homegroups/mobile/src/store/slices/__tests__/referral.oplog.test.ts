/**
 * referralSlice's callables (referral credits) against the normalized Firebase
 * operation log: name, payload and result mapping of getReferralStats,
 * generateReferralCode and applyReferralCode, the rejection messages, and the
 * state each outcome leaves.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. Money-adjacent: the referral-credit payloads are pinned
 * exactly.
 */
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

import {configureStore} from '@reduxjs/toolkit';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import referralReducer, {
  applyCode,
  fetchReferralStats,
  generateCode,
} from '../referralSlice';

const makeStore = () => configureStore({reducer: {referral: referralReducer}});

beforeEach(() => {
  resetOpLog();
});

describe('fetchReferralStats', () => {
  it('calls getReferralStats with {} and stores the stats and code', async () => {
    const stats = {
      code: 'HG-AB12',
      totalReferrals: 3,
      conversions: 1,
      rewardsEarned: 25,
    };
    seedCall('getReferralStats', stats);
    const store = makeStore();

    const action = await store.dispatch(fetchReferralStats());

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'getReferralStats', data: {}},
    ]);
    expect(action.payload).toEqual(stats);
    expect(store.getState().referral).toEqual({
      code: 'HG-AB12',
      stats,
      loading: false,
      error: null,
    });
  });

  it('rejects with the error message and keeps the old stats', async () => {
    failNext('call', new Error('internal'), 'getReferralStats');
    const store = makeStore();

    const action = await store.dispatch(fetchReferralStats());

    expect(action.type).toBe('referral/fetchReferralStats/rejected');
    expect(action.payload).toBe('internal');
    expect(store.getState().referral).toMatchObject({
      stats: null,
      loading: false,
      error: 'internal',
    });
  });
});

describe('generateCode', () => {
  it('calls generateReferralCode with the groupId only and stores the code', async () => {
    seedCall('generateReferralCode', {code: 'HG-NEW1', extra: 'ignored'});
    const store = makeStore();

    const action = await store.dispatch(generateCode({groupId: 'g1'}));

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'generateReferralCode', data: {groupId: 'g1'}},
    ]);
    expect(action.payload).toBe('HG-NEW1');
    expect(store.getState().referral.code).toBe('HG-NEW1');
  });

  it('updates stats.code when stats are loaded', async () => {
    seedCall('getReferralStats', {
      code: null,
      totalReferrals: 0,
      conversions: 0,
      rewardsEarned: 0,
    });
    seedCall('generateReferralCode', {code: 'HG-NEW1'});
    const store = makeStore();
    await store.dispatch(fetchReferralStats());

    await store.dispatch(generateCode({groupId: 'g1'}));

    expect(store.getState().referral.stats?.code).toBe('HG-NEW1');
  });

  it('rejects with the error message and stores no code', async () => {
    failNext('call', new Error('not-admin'), 'generateReferralCode');
    const store = makeStore();

    const action = await store.dispatch(generateCode({groupId: 'g1'}));

    expect(action.payload).toBe('not-admin');
    expect(store.getState().referral).toMatchObject({
      code: null,
      error: 'not-admin',
    });
  });
});

describe('applyCode', () => {
  it('calls applyReferralCode with {code, groupId} and returns the result', async () => {
    seedCall('applyReferralCode', {success: true, referralId: 'r1'});
    const store = makeStore();

    const action = await store.dispatch(
      applyCode({code: 'HG-AB12', groupId: 'g2'}),
    );

    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'applyReferralCode',
        data: {code: 'HG-AB12', groupId: 'g2'},
      },
    ]);
    expect(action.payload).toEqual({success: true, referralId: 'r1'});
    expect(store.getState().referral).toMatchObject({
      loading: false,
      error: null,
    });
  });

  it('rejects with the error message', async () => {
    failNext('call', new Error('already-applied'), 'applyReferralCode');
    const store = makeStore();

    const action = await store.dispatch(
      applyCode({code: 'HG-AB12', groupId: 'g2'}),
    );

    expect(action.payload).toBe('already-applied');
    expect(store.getState().referral.error).toBe('already-applied');
  });

  it('falls back to the default message for an error without one', async () => {
    failNext('call', {} as Error, 'applyReferralCode');
    const store = makeStore();

    const action = await store.dispatch(applyCode({code: 'X', groupId: 'g2'}));

    expect(action.payload).toBe('Failed to apply referral code');
  });
});
