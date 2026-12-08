/**
 * groupResourcesSlice against the normalized Firebase operation log, plus the
 * Storage call log for uploads (putFile then getDownloadURL on one path).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c, content):
 * written and passing on the namespaced API, and must pass unchanged after
 * the slice moves to the modular API.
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
jest.mock('@react-native-firebase/storage', () =>
  require('../../../../__mocks__/firebase-modular/storage'),
);

import {setCurrentUser} from '../../../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../../../__mocks__/firebase-modular/log';
import {
  getStorageLog,
  resetStorageLog,
} from '../../../../__mocks__/firebase-modular/storage';
import {
  addGroupResourceLink,
  deleteGroupResource,
  loadGroupResources,
  setUploadProgress,
  uploadGroupResource,
} from '../groupResourcesSlice';

const NOW = Date.parse('2026-03-10T15:00:00.000Z');
const NOW_TS = {__ts: NOW};

const run = (thunk: any, dispatch = jest.fn()) =>
  thunk(dispatch, () => ({}), undefined);

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'nextTick',
      'setImmediate',
      'clearImmediate',
      'queueMicrotask',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ],
  });
  resetOpLog();
  resetStorageLog();
  setCurrentUser({uid: 'u1', email: 'pat@example.com'});
});

afterEach(() => {
  setCurrentUser(null);
  jest.useRealTimers();
});

it('loadGroupResources queries active resources newest first', async () => {
  seedDoc('groups/g1/resources/r1', {
    title: 'Old',
    isActive: true,
    createdAt: 1,
  });
  seedDoc('groups/g1/resources/r2', {
    title: 'New',
    isActive: true,
    createdAt: 2,
  });
  seedDoc('groups/g1/resources/r3', {
    title: 'Gone',
    isActive: false,
    createdAt: 3,
  });

  const action = await run(loadGroupResources('g1'));

  expect(action.payload).toEqual({
    groupId: 'g1',
    resources: [
      {id: 'r2', title: 'New', isActive: true, createdAt: 2},
      {id: 'r1', title: 'Old', isActive: true, createdAt: 1},
    ],
  });
  expect(getOpLog()).toEqual([
    {
      op: 'getDocs',
      path: 'groups/g1/resources',
      constraints: [
        ['where', 'isActive', '==', true],
        ['orderBy', 'createdAt', 'desc'],
      ],
    },
  ]);
});

describe('uploadGroupResource', () => {
  const args = {
    groupId: 'g1',
    title: ' Big Book ',
    description: ' chapter 5 ',
    fileUri: 'file:///tmp/bb.pdf',
    filename: 'bb.pdf',
    fileSize: 2048,
    resourceType: 'pdf' as any,
  };

  it('uploads to Storage under a fresh resource id, then writes the resource document', async () => {
    seedDoc('users/u1', {displayName: 'Pat'});
    const dispatch = jest.fn();

    const action = await run(uploadGroupResource(args), dispatch);

    const path = 'groups/g1/resources/auto-1/bb.pdf';
    expect(getStorageLog()).toEqual([
      {op: 'putFile', path, file: 'file:///tmp/bb.pdf'},
      {op: 'getDownloadURL', path},
    ]);
    expect(dispatch).toHaveBeenCalledWith(setUploadProgress(1));
    const resource = {
      id: 'auto-1',
      groupId: 'g1',
      title: 'Big Book',
      type: 'pdf',
      source: 'upload',
      storageRef: path,
      downloadUrl: `https://mock-storage/${path}`,
      filename: 'bb.pdf',
      uploadedBy: 'u1',
      uploaderName: 'Pat',
      createdAt: NOW_TS,
      updatedAt: NOW_TS,
      isActive: true,
      description: 'chapter 5',
      fileSize: 2048,
    };
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1'},
      {op: 'set', path: 'groups/g1/resources/auto-1', data: resource},
    ]);
    expect(action.payload.id).toBe('auto-1');
  });

  it('defaults the type to other, falls back to the email, and omits empty optional fields', async () => {
    await run(
      uploadGroupResource({
        groupId: 'g1',
        title: 'Flyer',
        fileUri: 'file:///f.png',
        filename: 'f.png',
      }),
    );

    const [, write] = getOpLog();
    expect(write.data).toEqual(
      expect.objectContaining({type: 'other', uploaderName: 'pat@example.com'}),
    );
    expect(write.data).not.toHaveProperty('description');
    expect(write.data).not.toHaveProperty('fileSize');
  });

  it('refuses when signed out without touching Storage or Firestore', async () => {
    setCurrentUser(null);

    const action = await run(uploadGroupResource(args));

    expect(action.payload).toBe('Not authenticated');
    expect(getStorageLog()).toEqual([]);
    expect(getOpLog()).toEqual([]);
  });
});

describe('addGroupResourceLink', () => {
  it('writes an external link resource under an auto id with trimmed fields', async () => {
    seedDoc('users/u1', {displayName: 'Pat'});

    const action = await run(
      addGroupResourceLink({
        groupId: 'g1',
        title: ' Site ',
        description: ' info ',
        url: ' https://aa.org ',
        type: 'link' as any,
      }),
    );

    const resource = {
      id: 'auto-1',
      groupId: 'g1',
      title: 'Site',
      type: 'link',
      source: 'external_link',
      externalUrl: 'https://aa.org',
      uploadedBy: 'u1',
      uploaderName: 'Pat',
      createdAt: NOW_TS,
      updatedAt: NOW_TS,
      isActive: true,
      description: 'info',
    };
    expect(getOpLog()).toEqual([
      {op: 'get', path: 'users/u1'},
      {op: 'set', path: 'groups/g1/resources/auto-1', data: resource},
    ]);
    expect(getStorageLog()).toEqual([]);
    expect(action.payload.id).toBe('auto-1');
  });

  it('refuses when signed out', async () => {
    setCurrentUser(null);

    const action = await run(
      addGroupResourceLink({
        groupId: 'g1',
        title: 't',
        url: 'u',
        type: 'link' as any,
      }),
    );

    expect(action.payload).toBe('Not authenticated');
    expect(getOpLog()).toEqual([]);
  });
});

describe('deleteGroupResource', () => {
  it('calls deleteGroupResource with the group and resource ids', async () => {
    const action = await run(
      deleteGroupResource({groupId: 'g1', resourceId: 'r1'}),
    );

    expect(action.payload).toEqual({groupId: 'g1', resourceId: 'r1'});
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'deleteGroupResource',
        data: {groupId: 'g1', resourceId: 'r1'},
      },
    ]);
  });

  it('rejects with the callable error message', async () => {
    failNext('call', new Error('permission-denied'), 'deleteGroupResource');

    const action = await run(
      deleteGroupResource({groupId: 'g1', resourceId: 'r1'}),
    );

    expect(action.meta.requestStatus).toBe('rejected');
    expect(action.payload).toBe('permission-denied');
  });
});
