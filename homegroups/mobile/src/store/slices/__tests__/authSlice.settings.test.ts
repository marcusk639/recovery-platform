/**
 * Characterization: authSlice settings thunks (privacy, notifications, FCM
 * token, sponsor settings) as they behave on main before the split.
 */
import {
  makeStore,
  signedInStore,
  authState,
  entity,
  resetHarness,
  userModel,
  memberModel,
  log,
  modelUser,
  UID,
  updateUserPrivacySettings,
  updateUserNotificationSettings,
  updateFcmToken,
  updateSponsorSettings,
} from './authHarness';

beforeEach(resetHarness);

const privacy = {
  showSobrietyDate: true,
  allowDirectMessages: false,
  showPhoneNumber: true,
};
const sponsor = {isAvailable: true, requirements: ['r'], bio: 'b'} as any;

describe('signed-out guard', () => {
  it.each([
    ['updateUserPrivacySettings', () => updateUserPrivacySettings(privacy)],
    [
      'updateUserNotificationSettings',
      () => updateUserNotificationSettings({meetings: false}),
    ],
    ['updateSponsorSettings', () => updateSponsorSettings(sponsor)],
  ])('%s rejects with "User not logged in"', async (_name, thunk) => {
    const store = makeStore();
    const result: any = await store.dispatch(thunk() as any);
    expect(result.payload).toBe('User not logged in');
    expect(authState(store).status).toBe('failed');
    expect(authState(store).error).toBe('User not logged in');
    expect(userModel.update).not.toHaveBeenCalled();
  });
});

describe('updateUserPrivacySettings', () => {
  it('writes user doc and memberships, then upserts the returned user', async () => {
    userModel.update.mockResolvedValue(
      modelUser({
        privacySettings: {
          showRecoveryDate: true,
          showPhoneNumber: true,
          allowDirectMessages: false,
        },
      }),
    );
    const {store} = signedInStore();

    const result = await store.dispatch(updateUserPrivacySettings(privacy));

    expect(userModel.update).toHaveBeenCalledWith(UID, {
      privacySettings: {
        showRecoveryDate: true,
        allowDirectMessages: false,
        showPhoneNumber: true,
      },
    });
    expect(memberModel.updateUserAcrossMemberships).toHaveBeenCalledWith(UID, {
      showSobrietyDate: true,
      showPhoneNumber: true,
    });
    expect((result.payload as any).userData).toMatchObject({id: UID});
    expect(entity(store)).toMatchObject({
      showSobrietyDate: true,
      showPhoneNumber: true,
      privacySettings: {allowDirectMessages: false},
    });
    expect(authState(store).status).toBe('succeeded');
  });

  it('succeeds without an upsert when the model returns nothing', async () => {
    userModel.update.mockResolvedValue(undefined);
    const {store} = signedInStore();
    const result = await store.dispatch(updateUserPrivacySettings(privacy));
    expect(result.payload).toEqual({userData: null});
    expect(authState(store).users.ids).toEqual([]);
    expect(authState(store).status).toBe('succeeded');
  });

  it('logs and rejects on failure, with a fallback message', async () => {
    const {store} = signedInStore();
    const err = new Error('denied');
    userModel.update.mockRejectedValueOnce(err);
    const a = await store.dispatch(updateUserPrivacySettings(privacy));
    expect(a.payload).toBe('denied');
    expect(authState(store).status).toBe('failed');
    expect(log.error).toHaveBeenCalledWith(
      'Error updating privacy settings (UserModel)',
      err,
    );
    userModel.update.mockRejectedValueOnce({});
    const b = await store.dispatch(updateUserPrivacySettings(privacy));
    expect(b.payload).toBe('Failed to update privacy settings');
  });
});

describe('updateUserNotificationSettings', () => {
  it('uses the action type auth/updateNotificationSettings', () => {
    // As-is: the type string differs from the thunk's export name.
    expect(updateUserNotificationSettings.typePrefix).toBe(
      'auth/updateNotificationSettings',
    );
  });

  it('writes the partial settings verbatim and upserts the returned user', async () => {
    userModel.update.mockResolvedValue(
      modelUser({notificationSettings: {meetings: false}}),
    );
    const {store} = signedInStore();

    await store.dispatch(updateUserNotificationSettings({meetings: false}));

    // As-is: a partial object is sent as the whole notificationSettings.
    expect(userModel.update).toHaveBeenCalledWith(UID, {
      notificationSettings: {meetings: false},
    });
    expect(memberModel.updateUserAcrossMemberships).not.toHaveBeenCalled();
    expect(entity(store).notificationSettings).toEqual({
      meetings: false,
      announcements: true,
      celebrations: true,
    });
    expect(authState(store).status).toBe('succeeded');
  });

  it('logs and rejects on failure, with a fallback message', async () => {
    const {store} = signedInStore();
    const err = new Error('x');
    userModel.update.mockRejectedValueOnce(err);
    const a = await store.dispatch(updateUserNotificationSettings({}));
    expect(a.payload).toBe('x');
    expect(log.error).toHaveBeenCalledWith(
      'Error updating notification settings (UserModel)',
      err,
    );
    userModel.update.mockRejectedValueOnce({});
    const b = await store.dispatch(updateUserNotificationSettings({}));
    expect(b.payload).toBe('Failed to update notification settings');
    expect(authState(store).status).toBe('failed');
  });
});

describe('updateFcmToken', () => {
  it('adds a new token to the entity without touching status', async () => {
    const {store} = signedInStore({withEntity: true});
    const before = authState(store).status;

    const result = await store.dispatch(
      updateFcmToken({userId: UID, token: 'tok-2'}),
    );

    expect(userModel.addFcmToken).toHaveBeenCalledWith(UID, 'tok-2');
    expect(result.payload).toEqual({id: UID, fcmToken: 'tok-2'});
    expect(entity(store).fcmTokens).toEqual(['existing', 'tok-2']);
    expect(authState(store).status).toBe(before);
  });

  it('does not duplicate a token already held', async () => {
    const {store} = signedInStore({withEntity: true});
    await store.dispatch(updateFcmToken({userId: UID, token: 'existing'}));
    expect(entity(store).fcmTokens).toEqual(['existing']);
  });

  it('works without a signed-in user and ignores unknown entities', async () => {
    const store = makeStore();
    const result = await store.dispatch(
      updateFcmToken({userId: 'other', token: 't'}),
    );
    expect(result.type).toBe('auth/updateFcmToken/fulfilled');
    expect(authState(store).users.ids).toEqual([]);
  });

  it('only logs on failure: status and error are untouched', async () => {
    userModel.addFcmToken.mockRejectedValueOnce(new Error('net'));
    const store = makeStore();
    const result = await store.dispatch(
      updateFcmToken({userId: UID, token: 't'}),
    );
    expect(result.payload).toBe('net');
    expect(authState(store).status).toBe('idle');
    expect(authState(store).error).toBeNull();
    expect(log.error).toHaveBeenCalledWith(
      'FCM Token update failed (reducer)',
      'net',
    );
    userModel.addFcmToken.mockRejectedValueOnce({});
    const b = await store.dispatch(updateFcmToken({userId: UID, token: 't'}));
    expect(b.payload).toBe('Failed to update FCM token');
  });
});

describe('updateSponsorSettings', () => {
  it('writes user doc and memberships, replaces entity sponsorSettings', async () => {
    const {store} = signedInStore({withEntity: true});

    const result = await store.dispatch(updateSponsorSettings(sponsor));

    expect(userModel.update).toHaveBeenCalledWith(UID, {
      sponsorSettings: sponsor,
    });
    expect(memberModel.updateUserAcrossMemberships).toHaveBeenCalledWith(UID, {
      sponsorSettings: sponsor,
    });
    expect(result.payload).toEqual({id: UID, sponsorSettings: sponsor});
    expect(entity(store).sponsorSettings).toEqual(sponsor);
    expect(authState(store).status).toBe('succeeded');
  });

  it('rejects with the error message, or a fallback', async () => {
    const {store} = signedInStore();
    memberModel.updateUserAcrossMemberships.mockRejectedValueOnce(
      new Error('m'),
    );
    const a = await store.dispatch(updateSponsorSettings(sponsor));
    expect(a.payload).toBe('m');
    expect(authState(store).status).toBe('failed');
    userModel.update.mockRejectedValueOnce({});
    const b = await store.dispatch(updateSponsorSettings(sponsor));
    expect(b.payload).toBe('Failed to update sponsor settings');
    expect(authState(store).error).toBe('Failed to update sponsor settings');
  });
});
