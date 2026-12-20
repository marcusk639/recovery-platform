/**
 * Characterization of sponsorshipSlice's read thunks at the Firestore
 * boundary: the paths and query constraints they issue, how documents map
 * into payloads and state, and what they reject with. Oddities are pinned
 * as they are, with a comment; this suite does not fix behavior.
 */
import {
  buildStore,
  failOn,
  fakeTimestamp,
  fetchGroupSponsors,
  fetchGroupSponsorships,
  fetchSponsorshipAnalytics,
  firestoreCalls,
  querySnapshot,
  resetSponsorshipHarness,
  respondTo,
} from './sponsorshipHarness';
import {MemberModel} from '../../../models/MemberModel';

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

const sponsorship = (id: string, status: string, overrides = {}) => ({
  id,
  data: {
    groupId: 'group-1',
    sponsorId: 'sponsor-1',
    sponseeId: 'sponsee-1',
    sponsorName: 'S',
    sponseeName: 'P',
    status,
    startDate: day(1),
    endDate: null,
    createdAt: day(1),
    updatedAt: day(2),
    ...overrides,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  resetSponsorshipHarness();
});

describe('fetchGroupSponsorships', () => {
  it('queries sponsorships by groupId only', async () => {
    await buildStore().dispatch(fetchGroupSponsorships('group-1'));
    expect(firestoreCalls()).toEqual([
      {
        op: 'get',
        path: 'sponsorships',
        constraints: [['where', 'groupId', '==', 'group-1']],
      },
    ]);
  });

  it('returns raw {id, ...data} docs and stores them as ISO entities, newest first, with completed/terminated mapped to ended', async () => {
    respondTo(
      'get',
      'sponsorships',
      querySnapshot([
        sponsorship('s-old', 'completed', {endDate: day(5)}),
        sponsorship('s-new', 'terminated', {createdAt: day(9)}),
        sponsorship('s-mid', 'active', {createdAt: day(4)}),
      ]),
    );
    const store = buildStore();
    const result: any = await store.dispatch(fetchGroupSponsorships('group-1'));

    expect(result.payload[0]).toEqual({
      id: 's-old',
      ...sponsorship('s-old', 'completed', {endDate: day(5)}).data,
    });
    const state = store.getState().sponsorship;
    expect(state.loading).toBe(false);
    expect(state.sponsorships.ids).toEqual(['s-new', 's-mid', 's-old']);
    expect(state.sponsorships.entities['s-old']).toEqual({
      id: 's-old',
      groupId: 'group-1',
      sponsorId: 'sponsor-1',
      sponseeId: 'sponsee-1',
      sponsorName: 'S',
      sponseeName: 'P',
      startDate: day(1).toISOString(),
      endDate: day(5).toISOString(),
      status: 'ended',
      createdAt: day(1).toISOString(),
      updatedAt: day(2).toISOString(),
    });
    expect(state.sponsorships.entities['s-new']?.status).toBe('ended');
    expect(state.sponsorships.entities['s-mid']?.status).toBe('active');
  });

  // ODDITY: the thunk does not convert Firestore Timestamps to Dates, so on
  // real documents the fulfilled reducer's toISOString() throws out of
  // dispatch, and `loading` is left stuck at true.
  it('throws out of dispatch when the documents hold Timestamps', async () => {
    respondTo(
      'get',
      'sponsorships',
      querySnapshot([
        sponsorship('s-1', 'active', {
          startDate: fakeTimestamp('2026-01-01T00:00:00Z'),
        }),
      ]),
    );
    const store = buildStore();
    await expect(
      store.dispatch(fetchGroupSponsorships('group-1')),
    ).rejects.toThrow(TypeError);
    expect(store.getState().sponsorship.loading).toBe(true);
  });

  it('rejects with the error message, or the fallback for a non-Error', async () => {
    failOn('get', 'sponsorships', new Error('permission-denied'));
    const store = buildStore();
    const result: any = await store.dispatch(fetchGroupSponsorships('g'));
    expect(result.payload).toBe('permission-denied');
    expect(store.getState().sponsorship).toMatchObject({
      loading: false,
      error: 'permission-denied',
    });

    failOn('get', 'sponsorships', 'not an error');
    const again: any = await store.dispatch(fetchGroupSponsorships('g'));
    expect(again.payload).toBe('Failed to fetch sponsorships');
  });
});

describe('fetchSponsorshipAnalytics', () => {
  it('reads sponsorships, then challenges, then solutions, in that order', async () => {
    await buildStore().dispatch(fetchSponsorshipAnalytics('group-1'));
    expect(firestoreCalls()).toEqual([
      {
        op: 'get',
        path: 'sponsorships',
        constraints: [['where', 'groupId', '==', 'group-1']],
      },
      {op: 'get', path: 'groups/group-1/challenges', constraints: []},
      {op: 'get', path: 'groups/group-1/solutions', constraints: []},
    ]);
  });

  it('returns zeros and empty lists when there is no data', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(fetchSponsorshipAnalytics('g'));
    const empty = {
      successRate: 0,
      averageDuration: 0,
      commonChallenges: [],
      solutions: [],
    };
    expect(result.payload).toEqual(empty);
    expect(store.getState().sponsorship.analytics).toEqual(empty);
  });

  it('computes success rate, mean completed duration in days, top-5 challenges and solutions', async () => {
    respondTo(
      'get',
      'sponsorships',
      querySnapshot([
        sponsorship('a', 'completed', {endDate: day(11)}), // 10 days
        sponsorship('b', 'completed', {endDate: day(21)}), // 20 days
        sponsorship('c', 'active'),
        sponsorship('d', 'terminated', {endDate: day(3)}),
      ]),
    );
    const types = ['x', 'y', 'y', 'z', 'z', 'z', 'p', 'q', 'r'];
    respondTo(
      'get',
      'groups/g/challenges',
      querySnapshot(types.map((type, i) => ({id: `c${i}`, data: {type}}))),
    );
    respondTo(
      'get',
      'groups/g/solutions',
      querySnapshot([
        {id: 's1', data: {description: 'Call daily', successRate: 80, x: 1}},
      ]),
    );
    const result: any = await buildStore().dispatch(
      fetchSponsorshipAnalytics('g'),
    );
    expect(result.payload).toEqual({
      successRate: 50,
      averageDuration: 15,
      commonChallenges: [
        {challenge: 'z', count: 3},
        {challenge: 'y', count: 2},
        {challenge: 'x', count: 1},
        {challenge: 'p', count: 1},
        {challenge: 'q', count: 1},
      ],
      solutions: [{solution: 'Call daily', successRate: 80}],
    });
  });

  // ODDITY: like fetchGroupSponsorships, real Timestamps break the date
  // arithmetic; here the TypeError is caught and becomes the rejection.
  it('rejects with a TypeError message when a completed sponsorship holds Timestamps', async () => {
    respondTo(
      'get',
      'sponsorships',
      querySnapshot([
        sponsorship('a', 'completed', {
          startDate: fakeTimestamp('2026-01-01T00:00:00Z'),
          endDate: fakeTimestamp('2026-01-05T00:00:00Z'),
        }),
      ]),
    );
    const result: any = await buildStore().dispatch(
      fetchSponsorshipAnalytics('g'),
    );
    expect(result.type).toBe('sponsorship/fetchAnalytics/rejected');
    expect(result.payload).toMatch(/getTime is not a function/);
  });

  it('rejects with the message of a later read failure, or the fallback', async () => {
    failOn('get', 'groups/g/solutions', new Error('solutions denied'));
    const store = buildStore();
    const result: any = await store.dispatch(fetchSponsorshipAnalytics('g'));
    expect(result.payload).toBe('solutions denied');
    expect(store.getState().sponsorship.error).toBe('solutions denied');

    failOn('get', 'groups/g/challenges', {});
    const again: any = await store.dispatch(fetchSponsorshipAnalytics('g'));
    expect(again.payload).toBe('Failed to fetch analytics');
  });
});

describe('fetchGroupSponsors', () => {
  it('maps available members via MemberModel and issues no Firestore call itself', async () => {
    (MemberModel.getGroupMembers as jest.Mock).mockResolvedValueOnce([
      {id: 'm1', name: 'A', sponsorSettings: {isAvailable: true}},
      {id: 'm2', name: 'B', sponsorSettings: {isAvailable: false}},
      {
        id: 'm3',
        name: 'C',
        sobrietyDate: '2020-01-01',
        sponsorSettings: {isAvailable: true, requirements: ['r'], bio: 'b'},
      },
    ]);
    const store = buildStore();
    const result: any = await store.dispatch(fetchGroupSponsors('group-1'));
    expect(MemberModel.getGroupMembers).toHaveBeenCalledWith('group-1');
    expect(result.payload).toEqual([
      {id: 'm1', displayName: 'A', sobrietyDate: '', requirements: [], bio: ''},
      {
        id: 'm3',
        displayName: 'C',
        sobrietyDate: '2020-01-01',
        requirements: ['r'],
        bio: 'b',
      },
    ]);
    expect(store.getState().sponsorship.groupSponsors).toEqual({
      'group-1': ['m1', 'm3'],
    });
    expect(firestoreCalls()).toEqual([]);
  });
});
