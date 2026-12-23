/**
 * Characterization of groupResourcesSlice's upload and add-link thunks at
 * the Firebase boundary: id generation, the Storage upload, the uploader
 * name lookup, the written resource documents, payloads, state and
 * rejections. Oddities are pinned as they are, with a comment.
 */
import {
  addGroupResourceLink,
  autoIdPaths,
  buildStore,
  docSnapshot,
  emitUploadProgress,
  failOn,
  firebaseCalls,
  now,
  resetFirebaseFake,
  respondTo,
  signInAs,
  signOut,
  uploadGroupResource,
} from './firebaseFakeHarness';

const RESOURCES = 'groups/group-1/resources';
const FILE = `${RESOURCES}/auto-id-1/notes.pdf`;

beforeEach(() => {
  jest.clearAllMocks();
  resetFirebaseFake();
  respondTo(
    'get',
    'users/user-1',
    docSnapshot('user-1', {displayName: 'Dana'}),
  );
});

const upload = {
  groupId: 'group-1',
  title: '  Step study  ',
  description: '  Week 1  ',
  fileUri: 'file:///tmp/notes.pdf',
  filename: 'notes.pdf',
  fileSize: 2048,
  resourceType: 'pdf' as const,
};

const uploaded = {
  id: 'auto-id-1',
  groupId: 'group-1',
  title: 'Step study',
  type: 'pdf',
  source: 'upload',
  storageRef: FILE,
  downloadUrl: `https://files/${FILE}`,
  filename: 'notes.pdf',
  uploadedBy: 'user-1',
  uploaderName: 'Dana',
  createdAt: now(),
  updatedAt: now(),
  isActive: true,
  description: 'Week 1',
  fileSize: 2048,
};

describe('uploadGroupResource', () => {
  // ODDITY: the resource id is drawn from a `_temp` collection, not from
  // the resources collection it is written to.
  it('uploads, reads the uploader, then writes the resource doc', async () => {
    const result: any = await buildStore().dispatch(
      uploadGroupResource(upload),
    );
    expect(autoIdPaths()).toEqual(['_temp/auto-id-1']);
    expect(firebaseCalls()).toEqual([
      {op: 'putFile', path: FILE, fileUri: 'file:///tmp/notes.pdf'},
      {op: 'on', path: FILE, event: 'state_changed'},
      {op: 'getDownloadURL', path: FILE},
      {op: 'get', path: 'users/user-1'},
      {op: 'set', path: `${RESOURCES}/auto-id-1`, data: uploaded},
    ]);
    expect(result.payload).toEqual(uploaded);
  });

  // ODDITY: a whitespace-only description is kept as '', while '' and a
  // zero fileSize are dropped; type defaults to 'other'.
  it('applies the optional-field rules', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(
      uploadGroupResource({
        ...upload,
        description: '   ',
        fileSize: 0,
        resourceType: undefined,
      }),
    );
    const {fileSize, ...rest} = uploaded;
    expect(fileSize).toBe(2048);
    expect(result.payload).toEqual({...rest, type: 'other', description: ''});
    const noDescription: any = await store.dispatch(
      uploadGroupResource({...upload, description: ''}),
    );
    expect(noDescription.payload).not.toHaveProperty('description');
  });

  it('falls back to the auth email, then "Admin", for the uploader name', async () => {
    respondTo('get', 'users/user-1', docSnapshot('user-1', undefined));
    const store = buildStore();
    const byEmail: any = await store.dispatch(uploadGroupResource(upload));
    expect(byEmail.payload.uploaderName).toBe('user1@example.com');
    signInAs({uid: 'user-1', email: null});
    const byDefault: any = await store.dispatch(uploadGroupResource(upload));
    expect(byDefault.payload.uploaderName).toBe('Admin');
  });

  it('tracks progress and prepends the new resource to the group', async () => {
    emitUploadProgress([
      {bytesTransferred: 512, totalBytes: 2048},
      {bytesTransferred: 0, totalBytes: 0},
    ]);
    const store = buildStore();
    const seen: Array<[boolean, number]> = [];
    store.subscribe(() => {
      const {uploading, uploadProgress} = store.getState().groupResources;
      seen.push([uploading, uploadProgress]);
    });
    await store.dispatch(uploadGroupResource(upload));
    expect(seen).toEqual([
      [true, 0],
      [true, 0.25],
      [true, 0],
      [false, 0],
    ]);
    const state = store.getState().groupResources;
    expect(state.groupResourceIds).toEqual({'group-1': ['auto-id-1']});
    expect(state.resources.entities['auto-id-1']).toEqual(uploaded);
  });

  it('rejects unauthenticated callers before touching Firebase', async () => {
    signOut();
    const store = buildStore();
    const result: any = await store.dispatch(uploadGroupResource(upload));
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
    expect(store.getState().groupResources).toMatchObject({
      uploading: false,
      uploadProgress: 0,
      error: 'Not authenticated',
    });
  });

  it('rejects with the Storage error before any Firestore call', async () => {
    failOn('putFile', FILE, new Error('quota'));
    const result: any = await buildStore().dispatch(
      uploadGroupResource(upload),
    );
    expect(result.type).toBe('groupResources/upload/rejected');
    expect(result.payload).toBe('quota');
    expect(firebaseCalls().map(c => c.op)).toEqual(['putFile', 'on']);
  });

  // ODDITY: a failed doc write leaves the uploaded file orphaned in Storage.
  it('rejects with the write error after the file is uploaded', async () => {
    failOn('set', `${RESOURCES}/auto-id-1`, {});
    const store = buildStore();
    const result: any = await store.dispatch(uploadGroupResource(upload));
    expect(result.payload).toBe('Failed to upload resource');
    expect(firebaseCalls().map(c => c.op)).toEqual([
      'putFile',
      'on',
      'getDownloadURL',
      'get',
      'set',
    ]);
    expect(store.getState().groupResources.error).toBe(
      'Failed to upload resource',
    );
  });
});

describe('addGroupResourceLink', () => {
  const link = {
    groupId: 'group-1',
    title: ' Big Book ',
    description: ' Online ',
    url: ' https://example.org/bb ',
    type: 'link' as const,
  };
  const written = {
    id: 'auto-id-1',
    groupId: 'group-1',
    title: 'Big Book',
    type: 'link',
    source: 'external_link',
    externalUrl: 'https://example.org/bb',
    uploadedBy: 'user-1',
    uploaderName: 'Dana',
    createdAt: now(),
    updatedAt: now(),
    isActive: true,
    description: 'Online',
  };

  it('reads the uploader, then writes a new resources doc', async () => {
    const store = buildStore();
    const result: any = await store.dispatch(addGroupResourceLink(link));
    expect(autoIdPaths()).toEqual([`${RESOURCES}/auto-id-1`]);
    expect(firebaseCalls()).toEqual([
      {op: 'get', path: 'users/user-1'},
      {op: 'set', path: `${RESOURCES}/auto-id-1`, data: written},
    ]);
    expect(result.payload).toEqual(written);
    expect(store.getState().groupResources.groupResourceIds).toEqual({
      'group-1': ['auto-id-1'],
    });
  });

  it('omits an empty description and uses the email fallback', async () => {
    respondTo('get', 'users/user-1', docSnapshot('user-1', {}));
    const result: any = await buildStore().dispatch(
      addGroupResourceLink({...link, description: undefined}),
    );
    const {description, ...rest} = written;
    expect(description).toBe('Online');
    expect(result.payload).toEqual({
      ...rest,
      uploaderName: 'user1@example.com',
    });
  });

  it('rejects unauthenticated callers before touching Firebase', async () => {
    signOut();
    const result: any = await buildStore().dispatch(addGroupResourceLink(link));
    expect(result.payload).toBe('Not authenticated');
    expect(firebaseCalls()).toEqual([]);
  });

  // ODDITY: no pending/rejected reducers: errors never reach state.error.
  it('rejects with the write error without touching state', async () => {
    failOn('set', `${RESOURCES}/auto-id-1`, new Error('rules'));
    const store = buildStore();
    const result: any = await store.dispatch(addGroupResourceLink(link));
    expect(result.type).toBe('groupResources/addLink/rejected');
    expect(result.payload).toBe('rules');
    expect(store.getState().groupResources.error).toBeNull();
    failOn('set', `${RESOURCES}/auto-id-2`, {});
    const fallback: any = await store.dispatch(addGroupResourceLink(link));
    expect(fallback.payload).toBe('Failed to add resource link');
  });
});
