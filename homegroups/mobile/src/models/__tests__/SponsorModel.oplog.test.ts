/**
 * SponsorModel (sponsorships, requests, sponsor chat, availability) against
 * the normalized Firebase operation log. Characterization for the React
 * Native 0.88 upgrade (plan Task 7c-2): written and passing on the namespaced
 * API, and must pass unchanged after the model moves to the modular API.
 * UserModel and GroupModel are mocked (their reads have their own suites).
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('../UserModel', () => ({
  UserModel: {
    getCurrentUser: jest.fn(),
    fromFirestore: (d: any) => ({uid: d.id, ...d.data()}),
  },
}));
jest.mock('../GroupModel', () => ({GroupModel: {getMembers: jest.fn()}}));

import {setCurrentUser} from '../../../__mocks__/firebase-modular/auth';
import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../__mocks__/firebase-modular/log';
import SponsorModel from '../SponsorModel';
import {GroupModel} from '../GroupModel';
import {UserModel} from '../UserModel';

const SERVER_TS = {__fv: 'serverTimestamp'};
const model = SponsorModel.getInstance();
const getCurrentUser = UserModel.getCurrentUser as jest.Mock;

const sponsorship = (extra: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  sponsorId: 's1',
  sponseeId: 'u1',
  status: 'active',
  startDate: Timestamp.now(),
  createdAt: Timestamp.now(),
  updatedAt: Timestamp.now(),
  ...extra,
});

beforeEach(() => {
  resetOpLog();
  getCurrentUser.mockReset().mockResolvedValue({uid: 'u1', displayName: 'Pat'});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

/**
 * The rules let a user read only sponsorships where they are sponsorId or
 * sponseeId, so getGroupSponsorships reads only the signed-in user's own.
 */
describe('getGroupSponsorships', () => {
  beforeEach(() => {
    setCurrentUser({uid: 'u1'});
  });

  afterEach(() => {
    setCurrentUser(null);
  });

  it('queries own sponsorships as sponsor and as sponsee, merged by id in id order', async () => {
    seedDoc('sponsorships/sp3', sponsorship({sponsorId: 'u1', sponseeId: 'x'}));
    seedDoc('sponsorships/sp1', sponsorship());
    seedDoc('sponsorships/sp2', sponsorship({sponsorId: 'u1'}));
    seedDoc('sponsorships/sp0', sponsorship({sponseeId: 'x'}));

    const result = await model.getGroupSponsorships('g1');

    expect(result.map(s => s.id)).toEqual(['sp1', 'sp2', 'sp3']);
    expect(result[0].startDate).toBeInstanceOf(Date);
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

  it('refuses when signed out, reading nothing', async () => {
    setCurrentUser(null);

    await expect(model.getGroupSponsorships('g1')).rejects.toThrow(
      'User not authenticated',
    );
    expect(getOpLog()).toEqual([]);
  });
});

/**
 * Group-wide analytics need every sponsorship in the group, which the rules
 * deny to the client: they come from the getGroupSponsorshipAnalytics
 * callable, which returns the SponsorshipAnalytics shape.
 */
describe('getSponsorshipAnalytics', () => {
  it('calls getGroupSponsorshipAnalytics with the group, reads nothing, returns its result', async () => {
    const analytics = {
      successRate: 100,
      averageDuration: 30,
      commonChallenges: [],
      solutions: [],
    };
    seedDoc('sponsorships/sp1', sponsorship({status: 'completed'}));
    seedCall('getGroupSponsorshipAnalytics', analytics);

    expect(await model.getSponsorshipAnalytics('g1')).toEqual(analytics);
    expect(getOpLog()).toEqual([
      {op: 'call', path: 'getGroupSponsorshipAnalytics', data: {groupId: 'g1'}},
    ]);
  });

  it('rethrows a callable failure', async () => {
    const error = Object.assign(new Error('denied'), {
      code: 'functions/permission-denied',
    });
    failNext('call', error, 'getGroupSponsorshipAnalytics');

    await expect(model.getSponsorshipAnalytics('g1')).rejects.toBe(error);
  });
});

it('createSponsorship adds an active sponsorship with server timestamps', async () => {
  const id = await model.createSponsorship('g1', 's1', 'u1');

  expect(id).toEqual(expect.any(String));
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
  ]);
});

it('updateSponsorshipStatus sets endDate only when ending', async () => {
  seedDoc('sponsorships/sp1', sponsorship());

  await model.updateSponsorshipStatus('g1', 'sp1', 'completed');
  await model.updateSponsorshipStatus('g1', 'sp1', 'active');

  expect(getOpLog()).toEqual([
    {
      op: 'update',
      path: 'sponsorships/sp1',
      data: {status: 'completed', endDate: SERVER_TS, updatedAt: SERVER_TS},
    },
    {
      op: 'update',
      path: 'sponsorships/sp1',
      data: {status: 'active', endDate: null, updatedAt: SERVER_TS},
    },
  ]);
});

it('sponsor chat reads and adds messages under the sorted pair id', async () => {
  await model.getSponsorChatMessages('g1', 's1', 'a1');
  await model.sendSponsorChatMessage('g1', 's1', 'a1', 'Hi', 's1');

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'sponsorChats/a1_s1/messages',
      constraints: [['orderBy', 'timestamp', 'asc']],
    },
    {
      op: 'add',
      path: 'sponsorChats/a1_s1/messages',
      data: {text: 'Hi', senderId: 's1', timestamp: SERVER_TS, isRead: false},
    },
  ]);
});

it('getGroupSponsors queries available users by id, 30 per query', async () => {
  const members = Array.from({length: 31}, (_, i) => ({userId: `m${i}`}));
  (GroupModel.getMembers as jest.Mock).mockResolvedValue(members);

  await model.getGroupSponsors('g1');

  const ids = members.map(m => m.userId);
  const available = ['where', 'sponsorSettings.isAvailable', '==', true];
  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'users',
      constraints: [available, ['where', '__name__', 'in', ids.slice(0, 30)]],
    },
    {
      op: 'getDocs',
      path: 'users',
      constraints: [available, ['where', '__name__', 'in', ids.slice(30)]],
    },
  ]);
});

describe('requests', () => {
  const pendingChecks = [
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

  it('requestSponsorship checks, reads the sponsor, sets and re-reads the request', async () => {
    seedDoc('users/s1', {sponsorSettings: {isAvailable: true}});

    const {request} = await model.requestSponsorship('g1', 's1', 'Please');

    const path = `groups/g1/sponsorshipRequests/${request.id}`;
    expect(getOpLog()).toEqual([
      ...pendingChecks,
      {op: 'get', path: 'users/s1'},
      {
        op: 'set',
        path,
        data: {
          id: request.id,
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

  it('requestSponsorship refuses an existing sponsor or an unavailable one', async () => {
    seedDoc('sponsorships/sp1', sponsorship());
    await expect(model.requestSponsorship('g1', 's1', 'x')).rejects.toThrow(
      'You already have an active sponsor',
    );
    resetOpLog();
    seedDoc('users/s1', {sponsorSettings: {isAvailable: false}});
    await expect(model.requestSponsorship('g1', 's1', 'x')).rejects.toThrow(
      'not currently available',
    );
    expect(getOpLog()).toEqual([
      ...pendingChecks,
      {op: 'get', path: 'users/s1'},
    ]);
  });

  it('acceptSponsorshipRequest marks it accepted, then sets the sponsorship', async () => {
    seedDoc('groups/g1/sponsorshipRequests/r1', {
      sponseeId: 'a1',
      status: 'pending',
    });

    await model.acceptSponsorshipRequest('g1', 'r1');

    const log = getOpLog();
    const sponsorshipId = log[2].path.split('/')[1];
    expect(log).toEqual([
      {op: 'get', path: 'groups/g1/sponsorshipRequests/r1'},
      {
        op: 'update',
        path: 'groups/g1/sponsorshipRequests/r1',
        data: {status: 'accepted'},
      },
      {
        op: 'set',
        path: `sponsorships/${sponsorshipId}`,
        data: {
          id: sponsorshipId,
          groupId: 'g1',
          sponsorId: 'u1',
          sponseeId: 'a1',
          status: 'active',
          startDate: SERVER_TS,
          createdAt: SERVER_TS,
          updatedAt: SERVER_TS,
        },
      },
    ]);
  });

  it('rejectSponsorshipRequest marks it rejected; processed requests are refused', async () => {
    seedDoc('groups/g1/sponsorshipRequests/r1', {status: 'pending'});
    seedDoc('groups/g1/sponsorshipRequests/r2', {status: 'accepted'});

    await model.rejectSponsorshipRequest('g1', 'r1');
    await expect(model.rejectSponsorshipRequest('g1', 'r2')).rejects.toThrow(
      'Request already processed',
    );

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
});

it('updateSponsorAvailability merges the flag into the stored settings', async () => {
  seedDoc('users/u1', {sponsorSettings: {isAvailable: false, maxSponsees: 2}});

  await model.updateSponsorAvailability('g1', true);

  expect(getOpLog()).toEqual([
    {op: 'get', path: 'users/u1'},
    {
      op: 'update',
      path: 'users/u1',
      data: {sponsorSettings: {isAvailable: true, maxSponsees: 2}},
    },
  ]);
});

it('getActiveSponsorships queries every sponsorships collection', async () => {
  seedDoc('groups/g1/sponsorships/n1', sponsorship({sponsorId: 's1'}));

  const found = await (model as any).getActiveSponsorships('s1');

  expect(found.map((s: {id: string}) => s.id)).toEqual(['n1']);

  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'sponsorships',
      constraints: [
        ['where', 'sponsorId', '==', 's1'],
        ['where', 'status', '==', 'active'],
      ],
    },
  ]);
});
