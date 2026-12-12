/**
 * sponsorshipSlice's thunks against the normalized Firebase operation log:
 * sponsorship reads and writes, sponsor chat, requests (with their refusal
 * paths) and sponsor availability.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * sponsorship): written and passing on the namespaced API, and must pass
 * unchanged after the slice moves to the modular API. Thunks run without a
 * store, so only their Firebase traffic and results are observed.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('../../../models/MemberModel', () => ({
  MemberModel: {getGroupMembers: jest.fn(async () => [])},
}));

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {configureStore} from '@reduxjs/toolkit';
import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import sponsorshipReducer, {
  acceptSponsorshipRequest,
  createNewSponsorship,
  fetchGroupSponsorships,
  fetchSponsorChatMessages,
  fetchSponsorshipAnalytics,
  rejectSponsorshipRequest,
  requestSponsorship,
  sendSponsorChatMessage,
  updateSponsorAvailability,
  updateSponsorshipStatus,
} from '../sponsorshipSlice';

const SERVER_TS = {__fv: 'serverTimestamp'};
const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

beforeEach(() => {
  resetOpLog();
  setCurrentUser({uid: 'u1', displayName: 'Pat'});
});

/**
 * The rules let a user read only sponsorships where they are sponsorId or
 * sponseeId, so a groupId-only query is denied to everyone but super admins.
 * fetchGroupSponsorships reads only the signed-in user's own sponsorships in
 * the group: one query as sponsor, one as sponsee.
 */
describe('fetchGroupSponsorships', () => {
  const sponsorship = (extra: Record<string, unknown>) => ({
    groupId: 'g1',
    sponsorId: 's9',
    sponseeId: 'u9',
    sponsorName: 'S',
    sponseeName: 'P',
    status: 'active',
    startDate: Timestamp.fromMillis(1000),
    createdAt: Timestamp.fromMillis(2000),
    updatedAt: Timestamp.fromMillis(3000),
    ...extra,
  });

  it("queries the signed-in user's sponsorships in the group, as sponsor and as sponsee", async () => {
    await run(fetchGroupSponsorships('g1'));

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'sponsorships',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'sponsorId', '==', 'u1'],
        ],
      },
      {
        op: 'getDocs',
        path: 'sponsorships',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'sponseeId', '==', 'u1'],
        ],
      },
    ]);
  });

  it('merges both, de-duplicated by id, in document id order, with dates', async () => {
    seedDoc('sponsorships/sp3', sponsorship({sponsorId: 'u1'}));
    seedDoc('sponsorships/sp1', sponsorship({sponseeId: 'u1'}));
    seedDoc(
      'sponsorships/sp2',
      sponsorship({sponsorId: 'u1', sponseeId: 'u1'}),
    );
    seedDoc('sponsorships/sp0', sponsorship({})); // someone else's
    seedDoc('sponsorships/sp4', sponsorship({groupId: 'g2', sponsorId: 'u1'}));

    const store = configureStore({reducer: {sponsorship: sponsorshipReducer}});
    const action = await store.dispatch(fetchGroupSponsorships('g1'));

    expect(action.type).toBe('sponsorship/fetchGroupSponsorships/fulfilled');
    const payload = action.payload as Array<{id: string; startDate: Date}>;
    expect(payload.map(s => s.id)).toEqual(['sp1', 'sp2', 'sp3']);
    expect(payload[0].startDate).toEqual(new Date(1000));
    expect(store.getState().sponsorship.sponsorships.ids).toEqual([
      'sp1',
      'sp2',
      'sp3',
    ]);
    expect(
      store.getState().sponsorship.sponsorships.entities.sp1?.startDate,
    ).toBe(new Date(1000).toISOString());
  });

  it('refuses when signed out, reading nothing', async () => {
    setCurrentUser(null);

    const action = await run(fetchGroupSponsorships('g1'));

    expect(action.payload).toBe('User not authenticated');
    expect(getOpLog()).toEqual([]);
  });
});

/**
 * Group-wide analytics need every sponsorship in the group, which the rules
 * deny to the client, so they come from the getGroupSponsorshipAnalytics
 * callable (group admins only), which returns the SponsorshipAnalytics shape.
 */
describe('fetchSponsorshipAnalytics', () => {
  const analytics = {
    successRate: 50,
    averageDuration: 42.5,
    commonChallenges: [{challenge: 'time', count: 2}],
    solutions: [{solution: 'calls', successRate: 75}],
  };

  it('calls getGroupSponsorshipAnalytics with the group and reads nothing', async () => {
    seedDoc('sponsorships/sp1', {groupId: 'g1', status: 'completed'});
    seedCall('getGroupSponsorshipAnalytics', analytics);

    const action = await run(fetchSponsorshipAnalytics('g1'));

    expect(getOpLog()).toEqual([
      {op: 'call', path: 'getGroupSponsorshipAnalytics', data: {groupId: 'g1'}},
    ]);
    expect(action.type).toBe('sponsorship/fetchAnalytics/fulfilled');
    expect(action.payload).toEqual(analytics);
  });

  it('rejects with the error message when the callable fails', async () => {
    const error = Object.assign(new Error('Only group admins'), {
      code: 'functions/permission-denied',
    });
    failNext('call', error, 'getGroupSponsorshipAnalytics');

    const action = await run(fetchSponsorshipAnalytics('g1'));

    expect(action.type).toBe('sponsorship/fetchAnalytics/rejected');
    expect(action.payload).toBe('Only group admins');
  });
});

it('createNewSponsorship adds and updateSponsorshipStatus updates', async () => {
  seedDoc('sponsorships/sp1', {status: 'active'});

  const created = await run(
    createNewSponsorship({groupId: 'g1', sponsorId: 's1', sponseeId: 'u1'}),
  );
  await run(
    updateSponsorshipStatus({
      groupId: 'g1',
      sponsorshipId: 'sp1',
      status: 'terminated',
    }),
  );
  await run(
    updateSponsorshipStatus({
      groupId: 'g1',
      sponsorshipId: 'sp1',
      status: 'active',
    }),
  );

  expect(created.payload).toEqual(expect.any(String));
  expect(getOpLog()).toEqual([
    {
      op: 'add',
      path: 'sponsorships',
      data: {
        groupId: 'g1',
        sponsorId: 's1',
        sponseeId: 'u1',
        status: 'active',
        startDate: SERVER_TS,
        createdAt: SERVER_TS,
        updatedAt: SERVER_TS,
      },
    },
    {
      op: 'update',
      path: 'sponsorships/sp1',
      data: {status: 'terminated', endDate: SERVER_TS, updatedAt: SERVER_TS},
    },
    {
      op: 'update',
      path: 'sponsorships/sp1',
      data: {status: 'active', endDate: null, updatedAt: SERVER_TS},
    },
  ]);
});

it('sponsor chat thunks read and add under the sorted pair id', async () => {
  const pair = {groupId: 'g1', sponsorId: 's1', sponseeId: 'a1'};
  await run(fetchSponsorChatMessages(pair));
  await run(sendSponsorChatMessage({...pair, message: 'Hi', senderId: 'a1'}));

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'sponsorChats/a1_s1/messages',
      constraints: [['orderBy', 'timestamp', 'asc']],
    },
    {
      op: 'add',
      path: 'sponsorChats/a1_s1/messages',
      data: {text: 'Hi', senderId: 'a1', timestamp: SERVER_TS, isRead: false},
    },
  ]);
});

describe('requestSponsorship', () => {
  const checks = [
    {
      op: 'getDocs',
      path: 'sponsorships',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['where', 'sponseeId', '==', 'u1'],
        ['where', 'status', '==', 'active'],
      ],
    },
    {
      op: 'getDocs',
      path: 'groups/g1/sponsorshipRequests',
      constraints: [
        ['where', 'sponseeId', '==', 'u1'],
        ['where', 'status', '==', 'pending'],
      ],
    },
  ];
  const args = {groupId: 'g1', sponsorId: 's1', message: 'Please'};

  it('checks, sets the pending request, then reads it back', async () => {
    const action = await run(requestSponsorship(args));

    const id = action.payload.request.id;
    const path = `groups/g1/sponsorshipRequests/${id}`;
    expect(getOpLog()).toEqual([
      ...checks,
      {
        op: 'set',
        path,
        data: {
          id,
          sponsorId: 's1',
          sponseeId: 'u1',
          sponseeName: 'Pat',
          message: 'Please',
          status: 'pending',
          createdAt: SERVER_TS,
        },
      },
      {op: 'get', path},
    ]);
  });

  it('refuses without a user, or with a pending request, writing nothing', async () => {
    setCurrentUser(null);
    expect((await run(requestSponsorship(args))).payload).toBe(
      'User not authenticated',
    );
    setCurrentUser({uid: 'u1'});
    seedDoc('groups/g1/sponsorshipRequests/r0', {
      sponseeId: 'u1',
      status: 'pending',
    });
    expect((await run(requestSponsorship(args))).payload).toBe(
      'You already have a pending sponsorship request',
    );
    expect(getOpLog()).toEqual(checks);
  });
});

it('acceptSponsorshipRequest reads request and sponsor, updates, then sets', async () => {
  seedDoc('groups/g1/sponsorshipRequests/r1', {
    sponseeId: 'a1',
    sponseeName: 'Sam',
    status: 'pending',
  });
  seedDoc('users/u1', {displayName: 'Pat P'});

  const action = await run(
    acceptSponsorshipRequest({groupId: 'g1', requestId: 'r1'}),
  );

  const id = action.payload.sponsorship.id;
  expect(getOpLog()).toEqual([
    {op: 'get', path: 'groups/g1/sponsorshipRequests/r1'},
    {op: 'get', path: 'users/u1'},
    {
      op: 'update',
      path: 'groups/g1/sponsorshipRequests/r1',
      data: {status: 'accepted'},
    },
    {
      op: 'set',
      path: `sponsorships/${id}`,
      data: {
        id,
        groupId: 'g1',
        sponsorId: 'u1',
        sponsorName: 'Pat P',
        sponseeId: 'a1',
        sponseeName: 'Sam',
        status: 'active',
        startDate: SERVER_TS,
        createdAt: SERVER_TS,
        updatedAt: SERVER_TS,
      },
    },
  ]);
});

it('rejectSponsorshipRequest updates a pending request and refuses others', async () => {
  seedDoc('groups/g1/sponsorshipRequests/r1', {status: 'pending'});
  seedDoc('groups/g1/sponsorshipRequests/r2', {status: 'rejected'});

  await run(rejectSponsorshipRequest({groupId: 'g1', requestId: 'r1'}));
  const refused = await run(
    rejectSponsorshipRequest({groupId: 'g1', requestId: 'r2'}),
  );

  expect(refused.payload).toBe('Request already processed');
  expect(getOpLog()).toEqual([
    {op: 'get', path: 'groups/g1/sponsorshipRequests/r1'},
    {
      op: 'update',
      path: 'groups/g1/sponsorshipRequests/r1',
      data: {status: 'rejected'},
    },
    {op: 'get', path: 'groups/g1/sponsorshipRequests/r2'},
  ]);
});

it('updateSponsorAvailability defaults missing settings, then updates', async () => {
  seedDoc('users/u1', {displayName: 'Pat'});

  await run(updateSponsorAvailability({groupId: 'g1', isAvailable: true}));

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/u1'},
    {
      op: 'update',
      path: 'users/u1',
      data: {
        sponsorSettings: {
          isAvailable: true,
          maxSponsees: 3,
          requirements: [],
          bio: '',
        },
      },
    },
  ]);
});
