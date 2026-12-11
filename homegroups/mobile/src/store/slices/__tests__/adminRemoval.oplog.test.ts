/**
 * adminRemovalSlice's thunks against the normalized Firebase operation log:
 * the removal-request and vote reads and the three removal callables.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7b,
 * membership and roles): written and passing on the namespaced API, and must
 * pass unchanged after the slice moves to the modular API.
 */
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

import {
  Timestamp,
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
  castVote,
  fetchAdminRemovalRequests,
  fetchRemovalVotes,
  initiateAdminRemoval,
  submitAdminResponse,
} from '../adminRemovalSlice';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

beforeEach(() => {
  resetOpLog();
});

it('fetchAdminRemovalRequests filters by group, newest first', async () => {
  seedDoc('admin_removal_requests/r1', {
    groupId: 'g1',
    status: 'open',
    createdAt: Timestamp.now(),
    expiresAt: Timestamp.now(),
  });

  const action = await run(fetchAdminRemovalRequests('g1'));

  expect(action.payload.requests.map((r: any) => r.id)).toEqual(['r1']);
  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'admin_removal_requests',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['orderBy', 'createdAt', 'desc'],
      ],
    },
  ]);
});

it('fetchRemovalVotes reads the request votes subcollection', async () => {
  seedDoc('admin_removal_requests/r1/votes/u1', {
    userId: 'u1',
    vote: 'yes',
    votedAt: Timestamp.now(),
  });

  const action = await run(fetchRemovalVotes('r1'));

  expect(action.payload.votes).toHaveLength(1);
  expect(getOpLog()).toEqual([
    {op: 'getDocs', path: 'admin_removal_requests/r1/votes', constraints: []},
  ]);
});

it('the removal callables pass their params through', async () => {
  seedCall('initiateAdminRemoval', {requestId: 'r1'});
  const initiate = {
    groupId: 'g1',
    targetAdminId: 'u2',
    targetAdminName: 'Sam',
    reason: 'absent',
  };

  const first = await run(initiateAdminRemoval(initiate));
  await run(castVote({requestId: 'r1', vote: 'yes'}));
  await run(submitAdminResponse({requestId: 'r1', response: 'here'}));

  expect(first.payload).toEqual({requestId: 'r1'});
  expect(getOpLog()).toEqual([
    {op: 'call', path: 'initiateAdminRemoval', data: initiate},
    {
      op: 'call',
      path: 'voteOnAdminRemoval',
      data: {requestId: 'r1', vote: 'yes'},
    },
    {
      op: 'call',
      path: 'submitAdminRemovalResponse',
      data: {requestId: 'r1', response: 'here'},
    },
  ]);
});

it('rejects with the callable error message', async () => {
  failNext('call', new Error('Not a member'), 'voteOnAdminRemoval');

  const action = await run(castVote({requestId: 'r1', vote: 'no'}));

  expect(action.payload).toBe('Not a member');
});
