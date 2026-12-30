/**
 * Shared harness for the groupsSlice characterization specs
 * (groupsSlice.lifecycle / .thunks / .search). It pins what the slice does
 * today so the slice can be split into modules without changing behaviour.
 *
 * The jest.mock calls live here so the specs cannot drift apart on what is
 * stubbed. Spec files import ONLY from this module, which guarantees the mocks
 * are registered before groupsSlice is evaluated.
 *
 * Firebase is the operation-log mock (__mocks__/firebase-modular), so the
 * slice's own Firestore and callable traffic is real code against an in-memory
 * store. GroupModel is a set of jest.fns: its own reads are pinned elsewhere.
 */
import {configureStore} from '@reduxjs/toolkit';
import * as groupsSlice from '../groupsSlice';
import authReducer from '../authSlice';
import {GroupModel} from '../../../models/GroupModel';
import {trackActivity} from '../../../services/activityTracker';
import {syncUserClaims} from '../../../services/firebase/auth';
import {logger} from '../../../utils/logger';
import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
  seedQuery,
} from '../../../../__mocks__/firebase-modular/log';
import type {HomeGroup} from '../../../types';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {
    getUserGroups: jest.fn(),
    getById: jest.fn(),
    update: jest.fn(),
    completeDonation: jest.fn(),
    addMember: jest.fn(),
    removeMember: jest.fn(),
    searchGroups: jest.fn(),
    searchGroupsByLocation: jest.fn(),
    fromFirestore: jest.fn((doc: any) => ({
      id: doc.id,
      ...doc.data(),
      mapped: true,
    })),
  },
}));
jest.mock('../../../models/UserModel', () => ({UserModel: {}}));
jest.mock('../../../models/MemberModel', () => ({MemberModel: {}}));

jest.mock('../../../services/activityTracker', () => ({
  trackActivity: jest.fn(),
}));
jest.mock('../../../services/firebase/auth', () => ({
  syncUserClaims: jest.fn(),
}));
jest.mock('../../../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));

export const slice = groupsSlice;
export const groupsReducer = groupsSlice.default;
export {
  failNext,
  getOpLog,
  seedCall,
  seedQuery,
  setCurrentUser,
  GroupModel,
  trackActivity,
  syncUserClaims,
  logger,
};

/** The mocked GroupModel method `name`. */
export const model = (name: keyof typeof GroupModel) =>
  GroupModel[name] as unknown as jest.Mock;

export const makeStore = () =>
  configureStore({reducer: {groups: groupsReducer, auth: authReducer}});

export type Store = ReturnType<typeof makeStore>;

/** A minimal group; `extra` overrides any field. */
export const group = (id: string, extra: Partial<HomeGroup> = {}) =>
  ({id, name: `Group ${id}`, admins: [], ...extra}) as HomeGroup;

/** Resets the op log, every mock and the signed-in user (uid 'u1'). */
export const resetHarness = () => {
  jest.clearAllMocks();
  resetOpLog();
  setCurrentUser({uid: 'u1'});
  (syncUserClaims as jest.Mock).mockResolvedValue({success: true});
};
