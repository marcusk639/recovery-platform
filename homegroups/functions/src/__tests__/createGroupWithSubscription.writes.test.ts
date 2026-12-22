/**
 * createGroupWithSubscription writes: the group, its creator's member doc,
 * its meetings and its Treasurer/Secretary positions commit in ONE batch, so
 * a group is never saved half-built. Once that batch commits, the
 * subscription is never canceled. Meeting IDs are always generated here: a
 * client-supplied meeting ID must not let a caller overwrite another group's
 * meeting with admin privileges.
 */
jest.mock('firebase-admin', () => require('./createGroupFakes').adminModule);
jest.mock('firebase-functions/v2/https', () => require('./createGroupFakes').httpsModule);
jest.mock('firebase-functions/logger', () => require('./createGroupFakes').loggerModule);
jest.mock('../utils/stripe', () => require('./createGroupFakes').stripeModule);
jest.mock('../utils/firebase', () => require('./createGroupFakes').firebaseModule);

import { createGroupWithSubscription } from '../callable/createGroupWithSubscription';
import {
  MEETING,
  callAs,
  fakes,
  groupPaths,
  payload,
  resetFakes,
  stripeMock,
} from './createGroupFakes';

const call = (data: Record<string, unknown>) => callAs(createGroupWithSubscription, data);
const WITH_ATTEMPT = payload();
const WITHOUT_ATTEMPT = payload({ attemptId: undefined });

const positionsOf = (groupId: string) =>
  Object.entries(fakes.store)
    .filter(([p]) => p.startsWith(`groups/${groupId}/servicePositions/`))
    .map(([, doc]) => doc.name)
    .sort();
const meetingsOf = (groupId: string) =>
  Object.entries(fakes.store).filter(
    ([p, doc]) => p.startsWith('meetings/') && doc.groupId === groupId,
  );

beforeEach(() => {
  jest.resetAllMocks();
  resetFakes();
});

describe.each([
  ['with an attemptId', WITH_ATTEMPT],
  ['without an attemptId', WITHOUT_ATTEMPT],
])('createGroupWithSubscription writes, %s', (_label, request) => {
  it('commits the group, member, meetings and service positions in one batch', async () => {
    const { groupId } = await call(request);
    const groupBatch = fakes.batches.find((paths) => paths.includes(`groups/${groupId}`))!;
    expect(groupBatch).toEqual(
      expect.arrayContaining([
        `groups/${groupId}`,
        `members/${groupId}_user-1`,
        expect.stringMatching(/^meetings\//),
        expect.stringMatching(`^groups/${groupId}/servicePositions/`),
      ]),
    );
    expect(groupBatch.filter((p) => p.includes('/servicePositions/'))).toHaveLength(2);
    expect(positionsOf(groupId)).toEqual(['Secretary', 'Treasurer']);
  });

  it('returns the group it built, and keeps the subscription, when the read after the commit fails', async () => {
    // Reads of the group fail once it has been committed.
    fakes.onGet = (path) => {
      if (fakes.batches.some((paths) => paths.includes(path))) {
        throw Object.assign(new Error('DEADLINE_EXCEEDED'), { code: 4 });
      }
    };
    const result = await call(request);
    expect(result.success).toBe(true);
    expect(result.subscriptionId).toBe('sub_1');
    expect(result.group).toMatchObject({
      id: result.groupId,
      name: 'Serenity',
      stripeSubscriptionId: 'sub_1',
    });
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
  });

  it('treats a commit that applied but reported an error as saved, and keeps the subscription', async () => {
    fakes.failAfterCommit = Object.assign(new Error('DEADLINE_EXCEEDED'), {
      code: 4,
    });
    const result = await call(request);
    expect(result.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(positionsOf(result.groupId)).toEqual(['Secretary', 'Treasurer']);
  });

  // "Create Group" from the meeting finder: the directory row becomes the
  // group's meeting instead of staying unlinked beside a duplicate.
  it('links the unclaimed directory meeting the group was created from', async () => {
    fakes.store['meetings/dir1'] = { name: 'Dir', addedBy: 'system' };
    const { groupId } = await call({ ...request, meetings: [{ ...MEETING, id: 'dir1' }] });
    expect(meetingsOf(groupId).map(([path]) => path)).toEqual(['meetings/dir1']);
    expect(fakes.store['meetings/dir1']).toMatchObject({ id: 'dir1', groupId, name: 'Mon' });
  });

  it('takes over a directory meeting only once when the client sent its ID twice', async () => {
    fakes.store['meetings/dir1'] = { name: 'Dir', addedBy: 'system' };
    const { groupId } = await call({
      ...request,
      meetings: [
        { ...MEETING, id: 'dir1' },
        { ...MEETING, id: 'dir1', day: 'Friday' },
      ],
    });
    const paths = meetingsOf(groupId).map(([path]) => path);
    expect(paths).toHaveLength(2);
    expect(paths).toContain('meetings/dir1');
  });

  it('does not take over a meeting a user added, even without a group', async () => {
    fakes.store['meetings/user1'] = { name: 'Mine', addedBy: 'user-9' };
    const { groupId } = await call({ ...request, meetings: [{ ...MEETING, id: 'user1' }] });
    expect(fakes.store['meetings/user1']).toEqual({ name: 'Mine', addedBy: 'user-9' });
    expect(meetingsOf(groupId).map(([path]) => path)).not.toContain('meetings/user1');
  });

  it("ignores a client meeting ID that names another group's meeting", async () => {
    fakes.store['meetings/theirs'] = { name: 'Theirs', groupId: 'other', addedBy: 'system' };
    const { groupId } = await call({
      ...request,
      meetings: [{ ...MEETING, id: 'theirs' }],
    });
    expect(fakes.store['meetings/theirs']).toEqual({
      name: 'Theirs',
      groupId: 'other',
      addedBy: 'system',
    });
    const written = meetingsOf(groupId);
    expect(written).toHaveLength(1);
    expect(written[0][0]).not.toBe('meetings/theirs');
    expect(written[0][1].id).toBe(written[0][0].split('/')[1]);
  });

  it('writes every meeting, even when the client sent two with the same ID', async () => {
    const { groupId } = await call({
      ...request,
      meetings: [
        { ...MEETING, id: 'same' },
        { ...MEETING, id: 'same', day: 'Friday' },
      ],
    });
    const days = meetingsOf(groupId)
      .map(([, doc]) => doc.day)
      .sort();
    expect(days).toEqual(['Friday', 'Monday']);
  });
});

describe('createGroupWithSubscription — Firestore retried its own group commit', () => {
  it('treats ALREADY_EXISTS for its own write as saved, with positions present', async () => {
    fakes.failAfterCommit = Object.assign(new Error('ALREADY_EXISTS'), {
      code: 6,
    });
    const result = await call(WITH_ATTEMPT);
    expect(result.subscriptionId).toBe('sub_1');
    expect(stripeMock.subscriptionsCancel).not.toHaveBeenCalled();
    expect(groupPaths()).toHaveLength(1);
    expect(positionsOf(result.groupId)).toEqual(['Secretary', 'Treasurer']);
  });
});
