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
jest.mock('../../../models/MemberModel', () => ({
  MemberModel: {getGroupMembers: jest.fn(async () => [])},
}));

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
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

it('fetchGroupSponsorships and fetchSponsorshipAnalytics read the group', async () => {
  await run(fetchGroupSponsorships('g1'));
  await run(fetchSponsorshipAnalytics('g1'));

  const byGroup = [['where', 'groupId', '==', 'g1']];
  expect(getOpLog()).toEqual([
    {op: 'getDocs', path: 'sponsorships', constraints: byGroup},
    {op: 'getDocs', path: 'sponsorships', constraints: byGroup},
    {op: 'getDocs', path: 'groups/g1/challenges', constraints: []},
    {op: 'getDocs', path: 'groups/g1/solutions', constraints: []},
  ]);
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
