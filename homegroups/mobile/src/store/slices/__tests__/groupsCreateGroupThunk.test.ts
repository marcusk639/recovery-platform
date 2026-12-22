/**
 * The createGroup thunk's contract with CreateGroupScreen beyond the group
 * itself: the callable's error code rides on the rejection (the payload
 * stays the message the UI shows), and onSuccess learns whether the server
 * returned a group an earlier try of the same attempt created.
 */
import {configureStore} from '@reduxjs/toolkit';
import groupsReducer, {createGroup} from '../groupsSlice';

jest.mock('../../../services/firebase/auth', () => ({
  syncUserClaims: jest.fn(() => Promise.resolve({success: true})),
}));
jest.mock('../../../models/GroupModel', () => ({GroupModel: {}}));
jest.mock('../../../services/activityTracker', () => ({
  trackActivity: jest.fn(),
}));
jest.mock('@react-native-firebase/firestore', () => {
  const fn: any = () => ({collection: jest.fn()});
  fn.FieldValue = {};
  fn.Timestamp = {};
  return require('../../../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    fn,
  );
});

const mockCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: () => mockCallable,
    }),
  ),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: {uid: 'test-uid'},
    }),
  ),
);

const ARGS = {groupData: {name: 'G'}, meetings: [], paymentMethodId: 'pm_1'};
const store = () => configureStore({reducer: {groups: groupsReducer}});

beforeEach(() => jest.clearAllMocks());

describe('createGroup thunk — error code and replay', () => {
  it("carries the callable's error code on the rejection, keeping the message as the payload", async () => {
    const message = 'This group creation attempt was already used.';
    mockCallable.mockRejectedValue(
      Object.assign(new Error(message), {code: 'already-exists'}),
    );
    const s = store();
    const result: any = await s.dispatch(createGroup(ARGS));
    expect(result.type).toBe('groups/create/rejected');
    expect(result.payload).toBe(message);
    expect(result.meta.code).toBe('already-exists');
    expect(s.getState().groups.error).toBe(message);
  });

  it.each([
    [true, true],
    [undefined, false],
  ])(
    'tells onSuccess whether the server replayed an earlier try (replayed: %p)',
    async (replayed, expected) => {
      const group = {id: 'g1', name: 'G'};
      mockCallable.mockResolvedValue({data: {success: true, group, replayed}});
      const onSuccess = jest.fn();
      await store().dispatch(createGroup({...ARGS, onSuccess}));
      expect(onSuccess).toHaveBeenCalledWith(group, {replayed: expected});
    },
  );
});
