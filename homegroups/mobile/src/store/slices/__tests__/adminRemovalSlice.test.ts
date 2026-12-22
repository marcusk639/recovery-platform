/**
 * Characterization of adminRemovalSlice at the Firebase boundary: the
 * admin_removal_requests query, the votes subcollection read, the three
 * callables, document mapping, payloads, state and rejections. Oddities are
 * pinned as they are, with a comment.
 */
import {
  buildStore,
  failOn,
  fakeTimestamp,
  firebaseCalls,
  querySnapshot,
  resetFirebaseFake,
  respondTo,
} from './firebaseFakeExtensions';
import adminRemoval, {
  castVote,
  fetchAdminRemovalRequests,
  fetchRemovalVotes,
  initiateAdminRemoval,
  selectPendingRequestsForGroup,
  selectVotesForRequest,
  submitAdminResponse,
} from '../adminRemovalSlice';

const REQUESTS = 'admin_removal_requests';
const VOTES = `${REQUESTS}/req-1/votes`;
const make = () => buildStore({adminRemoval});
const ts = (iso: string) => fakeTimestamp(iso);

const requestDoc = {
  groupId: 'g1',
  targetAdminId: 'a1',
  targetAdminName: 'Alex',
  initiatedBy: 'u1',
  initiatedByName: 'Uma',
  reason: 'Inactive',
  status: 'pending',
  createdAt: ts('2026-03-01T00:00:00Z'),
  expiresAt: ts('2026-03-08T00:00:00Z'),
  votesFor: 2,
  votesAgainst: 1,
  votesAbstain: 0,
  totalEligibleVoters: 5,
  extra: 'dropped',
};
const request = {
  id: 'req-1',
  groupId: 'g1',
  targetAdminId: 'a1',
  targetAdminName: 'Alex',
  initiatedBy: 'u1',
  initiatedByName: 'Uma',
  reason: 'Inactive',
  status: 'pending',
  createdAt: '2026-03-01T00:00:00.000Z',
  expiresAt: '2026-03-08T00:00:00.000Z',
  resolvedAt: undefined,
  votesFor: 2,
  votesAgainst: 1,
  votesAbstain: 0,
  totalEligibleVoters: 5,
  adminResponse: undefined,
  adminRespondedAt: undefined,
};

beforeEach(() => resetFirebaseFake());

describe('fetchAdminRemovalRequests', () => {
  it("queries the group's requests newest first and maps them", async () => {
    respondTo(
      'get',
      REQUESTS,
      querySnapshot([
        {id: 'req-1', data: requestDoc},
        {
          id: 'req-2',
          data: {
            ...requestDoc,
            status: 'approved',
            resolvedAt: ts('2026-03-05T00:00:00Z'),
            adminResponse: 'ok',
            adminRespondedAt: ts('2026-03-02T00:00:00Z'),
          },
        },
      ]),
    );
    const store = make();
    const result: any = await store.dispatch(fetchAdminRemovalRequests('g1'));
    expect(firebaseCalls()).toEqual([
      {
        op: 'get',
        path: REQUESTS,
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['orderBy', 'createdAt', 'desc'],
        ],
      },
    ]);
    expect(result.payload.requests).toEqual([
      request,
      {
        ...request,
        id: 'req-2',
        status: 'approved',
        resolvedAt: '2026-03-05T00:00:00.000Z',
        adminResponse: 'ok',
        adminRespondedAt: '2026-03-02T00:00:00.000Z',
      },
    ]);
    expect(store.getState().adminRemoval.groupRequestIds).toEqual({
      g1: ['req-1', 'req-2'],
    });
    expect(
      selectPendingRequestsForGroup(store.getState() as any, 'g1'),
    ).toEqual([request]);
  });

  it('rejects a document without createdAt with the TypeError message', async () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- omitted on purpose
    const {createdAt, ...broken} = requestDoc;
    respondTo('get', REQUESTS, querySnapshot([{id: 'req-1', data: broken}]));
    const result: any = await make().dispatch(fetchAdminRemovalRequests('g1'));
    expect(result.payload).toMatch(/toDate/);
  });

  it('rejects with the read error message, or the fallback', async () => {
    failOn('get', REQUESTS, new Error('index'));
    const store = make();
    expect(
      ((await store.dispatch(fetchAdminRemovalRequests('g1'))) as any).payload,
    ).toBe('index');
    expect(store.getState().adminRemoval).toMatchObject({
      status: 'failed',
      error: 'index',
    });
    failOn('get', REQUESTS, {});
    expect(
      ((await make().dispatch(fetchAdminRemovalRequests('g1'))) as any).payload,
    ).toBe('Failed to fetch removal requests');
  });
});

describe('fetchRemovalVotes', () => {
  it('reads every vote of the request, unfiltered, keeping known fields', async () => {
    respondTo(
      'get',
      VOTES,
      querySnapshot([
        {
          id: 'u2',
          data: {
            userId: 'u2',
            userName: 'Bo',
            vote: 'yes',
            votedAt: ts('2026-03-02T00:00:00Z'),
            x: 1,
          },
        },
      ]),
    );
    const store = make();
    const result: any = await store.dispatch(fetchRemovalVotes('req-1'));
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: VOTES, constraints: []},
    ]);
    const votes = [
      {
        userId: 'u2',
        userName: 'Bo',
        vote: 'yes',
        votedAt: '2026-03-02T00:00:00.000Z',
      },
    ];
    expect(result.payload).toEqual({requestId: 'req-1', votes});
    expect(selectVotesForRequest(store.getState() as any, 'req-1')).toEqual(
      votes,
    );
  });

  // Oddity: no pending/rejected cases, so failures never reach state.
  it('rejects with a payload and leaves state alone', async () => {
    failOn('get', VOTES, new Error('rules'));
    const store = make();
    const before = store.getState();
    expect(
      ((await store.dispatch(fetchRemovalVotes('req-1'))) as any).payload,
    ).toBe('rules');
    expect(store.getState()).toEqual(before);
    failOn('get', VOTES, {});
    expect(
      ((await store.dispatch(fetchRemovalVotes('req-1'))) as any).payload,
    ).toBe('Failed to fetch votes');
  });
});

describe('callables', () => {
  const initiateArg = {
    groupId: 'g1',
    targetAdminId: 'a1',
    targetAdminName: 'Alex',
    reason: 'r',
  };
  const voteArg = {requestId: 'req-1', vote: 'abstain' as const};
  const responseArg = {requestId: 'req-1', response: 'I am here'};
  const cases = [
    {
      thunk: () => initiateAdminRemoval(initiateArg),
      arg: initiateArg,
      name: 'initiateAdminRemoval',
      fallback: 'Failed to initiate removal',
    },
    {
      thunk: () => castVote(voteArg),
      arg: voteArg,
      name: 'voteOnAdminRemoval',
      fallback: 'Failed to cast vote',
    },
    {
      thunk: () => submitAdminResponse(responseArg),
      arg: responseArg,
      name: 'submitAdminRemovalResponse',
      fallback: 'Failed to submit response',
    },
  ];

  it.each(cases)(
    '$name passes the params through and returns result.data',
    async ({thunk, arg, name}) => {
      respondTo('callable', name, {data: {requestId: 'req-9', success: true}});
      const store = make();
      const before = store.getState();
      const result: any = await store.dispatch(thunk());
      expect(firebaseCalls()).toEqual([
        {op: 'callable', path: name, data: arg},
      ]);
      expect(result.payload).toEqual({requestId: 'req-9', success: true});
      expect(store.getState()).toEqual(before);
    },
  );

  it.each(cases)(
    '$name rejects with the error message, or the fallback',
    async ({thunk, name, fallback}) => {
      failOn('callable', name, new Error('denied'));
      expect(((await make().dispatch(thunk())) as any).payload).toBe('denied');
      failOn('callable', name, {});
      expect(((await make().dispatch(thunk())) as any).payload).toBe(fallback);
    },
  );
});
