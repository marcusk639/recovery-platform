/**
 * requestGroupAdminAccess keeps the callable's error code, so the claim flow
 * can tell a real refusal from an outage and Crashlytics can group by code.
 * refreshGroupById re-reads a group even when the cached copy is fresh, so the
 * claim flow can check whether the web page already granted admin.
 */
import {configureStore} from '@reduxjs/toolkit';
import functions from '@react-native-firebase/functions';
import groupsReducer, {
  fetchGroupById,
  refreshGroupById,
  requestGroupAdminAccess,
} from '../groupsSlice';
import {GroupModel} from '../../../models/GroupModel';

jest.mock('../../../services/firebase/auth', () => ({
  syncUserClaims: jest.fn(() =>
    Promise.resolve({success: true, message: 'ok'}),
  ),
}));
jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {getById: jest.fn()},
}));
jest.mock('../../../services/activityTracker', () => ({
  trackActivity: jest.fn(),
}));

const makeStore = () => configureStore({reducer: {groups: groupsReducer}});
const grantArgs = {groupId: 'g1', userId: 'u1', subscriptionId: 'sub_1'};

function callableRejects(error: unknown) {
  (functions().httpsCallable as jest.Mock).mockImplementation(() =>
    jest.fn(() => Promise.reject(error)),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('requestGroupAdminAccess rejection', () => {
  it("keeps the callable's code and message", async () => {
    callableRejects({
      code: 'functions/failed-precondition',
      message: 'This group already has an admin.',
    });
    const store = makeStore();

    const action = await store.dispatch(requestGroupAdminAccess(grantArgs));

    expect(action.payload).toEqual({
      code: 'functions/failed-precondition',
      message: 'This group already has an admin.',
    });
    // The claim flow reports the failure itself; a global error would also
    // raise GroupListScreen's alert, even after a recovered grant.
    expect(store.getState().groups.error).toBeNull();
    expect(store.getState().groups.status).not.toBe('failed');
  });

  it('uses a generic message and no code for an error without them', async () => {
    callableRejects(new Error(''));
    const store = makeStore();

    const action = await store.dispatch(requestGroupAdminAccess(grantArgs));

    expect(action.payload).toEqual({
      code: undefined,
      message: 'Failed to request admin access with subscription.',
    });
  });
});

describe('refreshGroupById', () => {
  it('re-reads a group even when the cached copy is fresh', async () => {
    (GroupModel.getById as jest.Mock).mockResolvedValue({
      id: 'g1',
      admins: ['other'],
    });
    const store = makeStore();
    await store.dispatch(fetchGroupById('g1'));
    (GroupModel.getById as jest.Mock).mockResolvedValue({
      id: 'g1',
      admins: ['u1'],
    });

    const group = await store.dispatch(refreshGroupById('g1')).unwrap();

    expect(GroupModel.getById).toHaveBeenCalledTimes(2);
    expect(group.admins).toEqual(['u1']);
    expect(store.getState().groups.groups.entities.g1?.admins).toEqual(['u1']);
  });

  it('rejects when the group no longer exists', async () => {
    (GroupModel.getById as jest.Mock).mockResolvedValue(null);
    const store = makeStore();

    await expect(store.dispatch(refreshGroupById('g1')).unwrap()).rejects.toBe(
      'Group not found',
    );
  });
});
