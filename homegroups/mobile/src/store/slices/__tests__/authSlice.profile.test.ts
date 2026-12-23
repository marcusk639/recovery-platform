/**
 * Characterization: authSlice profile-field thunks (display name, sobriety
 * date, photo, phone number) as they behave on main before the split.
 */
import {
  makeStore,
  signedInStore,
  authState,
  entity,
  resetHarness,
  userModel,
  memberModel,
  UID,
  updateDisplayName,
  updateSobrietyDate,
  updateUserPhoto,
  updateUserPhoneNumber,
} from './authHarness';

beforeEach(resetHarness);

describe('signed-out guard', () => {
  it.each([
    ['updateDisplayName', () => updateDisplayName({displayName: 'x'})],
    ['updateSobrietyDate', () => updateSobrietyDate({date: null})],
    ['updateUserPhoto', () => updateUserPhoto('u')],
    ['updateUserPhoneNumber', () => updateUserPhoneNumber('1')],
  ])('%s rejects with "User not logged in"', async (_name, thunk) => {
    const store = makeStore();
    const result: any = await store.dispatch(thunk() as any);
    expect(result.payload).toBe('User not logged in');
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('User not logged in');
    expect(userModel.update).not.toHaveBeenCalled();
    expect(userModel.updatePhotoURL).not.toHaveBeenCalled();
  });
});

describe('updateDisplayName', () => {
  it('trims, writes auth profile, user doc and memberships, updates entity', async () => {
    const {store, user} = signedInStore({withEntity: true});

    const result = await store.dispatch(
      updateDisplayName({displayName: '  New Name '}),
    );

    expect(result.type).toBe('auth/updateDisplayName/fulfilled');
    expect(result.payload).toEqual({id: UID, displayName: 'New Name'});
    expect(user.updateProfile).toHaveBeenCalledWith({displayName: 'New Name'});
    expect(userModel.update).toHaveBeenCalledWith(UID, {
      displayName: 'New Name',
    });
    expect(memberModel.updateUserAcrossMemberships).toHaveBeenCalledWith(UID, {
      displayName: 'New Name',
    });
    expect(entity(store).displayName).toBe('New Name');
    expect(authState(store).status).toBe('succeeded');
    expect(authState(store).error).toBeNull();
  });

  it('succeeds without creating an entity that was never loaded', async () => {
    const {store} = signedInStore();
    await store.dispatch(updateDisplayName({displayName: 'X'}));
    expect(authState(store).users.ids).toEqual([]);
    expect(authState(store).status).toBe('succeeded');
  });

  it('has no pending case: status is untouched while in flight', () => {
    const {store, user} = signedInStore();
    user.updateProfile.mockReturnValue(new Promise(() => {}));
    store.dispatch(updateDisplayName({displayName: 'X'}));
    expect(authState(store).status).toBe('idle');
  });

  it('rejects with the error message, or a fallback', async () => {
    const {store} = signedInStore();
    userModel.update.mockRejectedValueOnce(new Error('nope'));
    const a = await store.dispatch(updateDisplayName({displayName: 'X'}));
    expect(a.payload).toBe('nope');
    expect(authState(store).error).toBe('nope');
    expect(authState(store).status).toBe('failed');

    userModel.update.mockRejectedValueOnce({});
    const b = await store.dispatch(updateDisplayName({displayName: 'X'}));
    expect(b.payload).toBe('Failed to update display name');
  });
});

describe('updateSobrietyDate', () => {
  it('writes the ISO date as recoveryDate and updates the entity', async () => {
    const {store} = signedInStore({withEntity: true});
    const date = new Date('2021-02-03T00:00:00.000Z');

    const result = await store.dispatch(updateSobrietyDate({date}));

    expect(userModel.update).toHaveBeenCalledWith(UID, {
      recoveryDate: '2021-02-03T00:00:00.000Z',
    });
    expect(result.payload).toEqual({
      id: UID,
      sobrietyStartDate: '2021-02-03T00:00:00.000Z',
    });
    expect(entity(store).sobrietyStartDate).toBe('2021-02-03T00:00:00.000Z');
    expect(authState(store).status).toBe('succeeded');
  });

  it('clearing the date writes recoveryDate: undefined', async () => {
    const {store} = signedInStore({withEntity: true});
    await store.dispatch(updateSobrietyDate({date: null}));
    // As-is: undefined, not a field delete, is sent to the model, while the
    // slice records null. Whether Firestore clears it depends on UserModel.
    expect(userModel.update).toHaveBeenCalledWith(UID, {
      recoveryDate: undefined,
    });
    expect(entity(store).sobrietyStartDate).toBeNull();
  });

  it('rejects with the error message, or a fallback', async () => {
    const {store} = signedInStore();
    userModel.update.mockRejectedValueOnce(new Error('nope'));
    const a = await store.dispatch(updateSobrietyDate({date: null}));
    expect(a.payload).toBe('nope');
    expect(authState(store).status).toBe('failed');
    userModel.update.mockRejectedValueOnce({});
    const b = await store.dispatch(updateSobrietyDate({date: null}));
    expect(b.payload).toBe('Failed to update sobriety date');
    expect(authState(store).error).toBe('Failed to update sobriety date');
  });
});

describe('updateUserPhoto', () => {
  it('writes the photo to the user doc and memberships, updates entity', async () => {
    const {store} = signedInStore({withEntity: true});

    const result = await store.dispatch(updateUserPhoto('https://img/2'));

    expect(userModel.updatePhotoURL).toHaveBeenCalledWith(UID, 'https://img/2');
    expect(memberModel.updateUserAcrossMemberships).toHaveBeenCalledWith(UID, {
      photoUrl: 'https://img/2',
    });
    expect(result.payload).toEqual({id: UID, photoURL: 'https://img/2'});
    expect(entity(store).photoURL).toBe('https://img/2');
    expect(authState(store).status).toBe('succeeded');
  });

  it('rejects with the error message, or a fallback', async () => {
    const {store} = signedInStore();
    userModel.updatePhotoURL.mockRejectedValueOnce(new Error('too big'));
    const a = await store.dispatch(updateUserPhoto('u'));
    expect(a.payload).toBe('too big');
    expect(authState(store).error).toBe('too big');
    expect(authState(store).status).toBe('failed');

    userModel.updatePhotoURL.mockRejectedValueOnce({});
    const b = await store.dispatch(updateUserPhoto('u'));
    expect(b.payload).toBe('Failed to update profile photo');
    expect(authState(store).error).toBe('Failed to update profile photo');
  });
});

describe('updateUserPhoneNumber', () => {
  it('goes loading, writes the number and updates the entity', async () => {
    const {store} = signedInStore({withEntity: true});
    const pending = store.dispatch(updateUserPhoneNumber('555-0100'));
    expect(authState(store).status).toBe('loading');

    const result = await pending;

    expect(userModel.update).toHaveBeenCalledWith(UID, {
      phoneNumber: '555-0100',
    });
    expect(result.payload).toEqual({id: UID, phoneNumber: '555-0100'});
    expect(entity(store).phoneNumber).toBe('555-0100');
    expect(authState(store).status).toBe('succeeded');
    expect(authState(store).error).toBeNull();
  });

  it('accepts null to clear the number', async () => {
    const {store} = signedInStore({withEntity: true});
    await store.dispatch(updateUserPhoneNumber(null));
    expect(userModel.update).toHaveBeenCalledWith(UID, {phoneNumber: null});
    expect(entity(store).phoneNumber).toBeNull();
  });

  it('rejects with the error message, or a fallback', async () => {
    const {store} = signedInStore();
    userModel.update.mockRejectedValueOnce(new Error('bad'));
    const a = await store.dispatch(updateUserPhoneNumber('1'));
    expect(a.payload).toBe('bad');
    expect(authState(store).status).toBe('failed');
    userModel.update.mockRejectedValueOnce({});
    const b = await store.dispatch(updateUserPhoneNumber('1'));
    expect(b.payload).toBe('Failed to update phone number');
    expect(authState(store).error).toBe('Failed to update phone number');
  });
});
