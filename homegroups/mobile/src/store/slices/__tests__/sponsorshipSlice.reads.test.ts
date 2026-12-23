/**
 * Sponsorship read thunks at the Firestore and callable boundaries.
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
import {getFunctions} from '@react-native-firebase/functions';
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
    startDate: fakeTimestamp(day(1).toISOString()),
    endDate: null,
    createdAt: fakeTimestamp(day(1).toISOString()),
    updatedAt: fakeTimestamp(day(2).toISOString()),
    ...overrides,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  resetSponsorshipHarness();
  (getFunctions() as any).httpsCallable.mockReset();
});

describe('fetchGroupSponsorships', () => {
  it('queries the signed-in user as sponsor and sponsee', async () => {
    await buildStore().dispatch(fetchGroupSponsorships('group-1'));
    expect(firestoreCalls()).toEqual([
      {
        op: 'get',
        path: 'sponsorships',
        constraints: [
          ['where', 'groupId', '==', 'group-1'],
          ['where', 'sponsorId', '==', 'user-1'],
        ],
      },
      {
        op: 'get',
        path: 'sponsorships',
        constraints: [
          ['where', 'groupId', '==', 'group-1'],
          ['where', 'sponseeId', '==', 'user-1'],
        ],
      },
    ]);
  });

  it('converts and deduplicates documents and stores ISO entities, newest first', async () => {
    respondTo(
      'get',
      'sponsorships',
      querySnapshot([
        sponsorship('s-old', 'completed', {
          endDate: fakeTimestamp(day(5).toISOString()),
        }),
        sponsorship('s-new', 'terminated', {
          createdAt: fakeTimestamp(day(9).toISOString()),
        }),
        sponsorship('s-mid', 'active', {
          createdAt: fakeTimestamp(day(4).toISOString()),
        }),
      ]),
    );
    const store = buildStore();
    const result: any = await store.dispatch(fetchGroupSponsorships('group-1'));

    expect(result.payload.map((item: any) => item.id)).toEqual([
      's-mid',
      's-new',
      's-old',
    ]);
    expect(result.payload[2].startDate).toEqual(day(1));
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

  it('converts Firestore Timestamps before storing entities', async () => {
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
    const result = await store.dispatch(fetchGroupSponsorships('group-1'));
    expect(result.type).toBe('sponsorship/fetchGroupSponsorships/fulfilled');
    expect(
      store.getState().sponsorship.sponsorships.entities['s-1']?.startDate,
    ).toBe('2026-01-01T00:00:00.000Z');
    expect(store.getState().sponsorship.loading).toBe(false);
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
  const analytics = {
    successRate: 50,
    averageDuration: 15,
    commonChallenges: [{challenge: 'z', count: 3}],
    solutions: [{solution: 'Call daily', successRate: 80}],
  };
  const callable = () => (getFunctions() as any).httpsCallable as jest.Mock;

  it('calls the analytics callable without Firestore reads', async () => {
    const invoke = jest.fn().mockResolvedValue({data: analytics});
    callable().mockReturnValue(invoke);
    await buildStore().dispatch(fetchSponsorshipAnalytics('group-1'));
    expect(callable()).toHaveBeenCalledWith('getGroupSponsorshipAnalytics');
    expect(invoke).toHaveBeenCalledWith({groupId: 'group-1'});
    expect(firestoreCalls()).toEqual([]);
  });

  it('returns and stores empty analytics from the callable', async () => {
    const store = buildStore();
    const empty = {
      successRate: 0,
      averageDuration: 0,
      commonChallenges: [],
      solutions: [],
    };
    callable().mockReturnValue(jest.fn().mockResolvedValue({data: empty}));
    const result: any = await store.dispatch(fetchSponsorshipAnalytics('g'));
    expect(result.payload).toEqual(empty);
    expect(store.getState().sponsorship.analytics).toEqual(empty);
  });

  it('returns the callable analytics unchanged', async () => {
    callable().mockReturnValue(jest.fn().mockResolvedValue({data: analytics}));
    const result: any = await buildStore().dispatch(
      fetchSponsorshipAnalytics('g'),
    );
    expect(result.payload).toEqual(analytics);
  });

  it('stores the returned analytics in state', async () => {
    callable().mockReturnValue(jest.fn().mockResolvedValue({data: analytics}));
    const store = buildStore();
    await store.dispatch(fetchSponsorshipAnalytics('g'));
    expect(store.getState().sponsorship.analytics).toEqual(analytics);
    expect(store.getState().sponsorship.loading).toBe(false);
  });

  it('rejects with the callable failure message, or the fallback', async () => {
    const invoke = jest
      .fn()
      .mockRejectedValueOnce(new Error('analytics denied'))
      .mockRejectedValueOnce({});
    callable().mockReturnValue(invoke);
    const store = buildStore();
    const result: any = await store.dispatch(fetchSponsorshipAnalytics('g'));
    expect(result.payload).toBe('analytics denied');
    expect(store.getState().sponsorship.error).toBe('analytics denied');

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
