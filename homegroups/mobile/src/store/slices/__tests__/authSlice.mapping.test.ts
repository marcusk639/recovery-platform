/**
 * Characterization: how authSlice maps a model User / raw UserDocument into
 * the users entity (mapUserToSliceData), observed through fetchUserData.
 */
import {
  makeStore,
  entity,
  resetHarness,
  userModel,
  modelUser,
  UID,
  fetchUserData,
} from './authHarness';

beforeEach(resetHarness);

async function mapped(user: unknown) {
  userModel.getById.mockResolvedValue(user);
  const store = makeStore();
  const result = await store.dispatch(fetchUserData(UID));
  return {payload: result.payload as any, store};
}

const ts = (iso: string) => ({toDate: () => new Date(iso)});

describe('mapUserToSliceData', () => {
  it('fills defaults for a sparse model user', async () => {
    const {payload, store} = await mapped({uid: UID});

    expect(payload).toEqual({
      id: UID,
      uid: UID,
      email: null,
      displayName: null,
      photoURL: null,
      homeGroups: [],
      adminGroups: undefined,
      phoneNumber: null,
      showPhoneNumber: false,
      showSobrietyDate: false,
      sobrietyStartDate: null,
      subscriptionTier: 'free',
      subscriptionValidUntil: null,
      role: 'user',
      favoriteMeetings: [],
      notificationSettings: {
        meetings: true,
        announcements: true,
        celebrations: true,
      },
      privacySettings: {allowDirectMessages: true},
      fcmTokens: [],
      sponsorSettings: {
        isAvailable: false,
        requirements: ['30 days sober', 'Working the steps'],
        bio: '',
      },
    });
    expect(entity(store)).toEqual(payload);
  });

  it('maps a full model user', async () => {
    const sponsorSettings = {isAvailable: true, requirements: [], bio: 'hi'};
    const {payload} = await mapped(
      modelUser({
        photoUrl: 'https://img/1',
        recoveryDate: '2020-01-01T00:00:00.000Z',
        phoneNumber: '555',
        fcmTokens: ['t1'],
        role: 'admin',
        favoriteMeetings: ['m1'],
        sponsorSettings,
        privacySettings: {
          showPhoneNumber: true,
          showRecoveryDate: true,
          allowDirectMessages: false,
        },
      }),
    );

    expect(payload).toMatchObject({
      email: 'member@example.test',
      displayName: 'Member',
      photoURL: 'https://img/1',
      homeGroups: ['g1'],
      phoneNumber: '555',
      showPhoneNumber: true,
      showSobrietyDate: true,
      sobrietyStartDate: '2020-01-01T00:00:00.000Z',
      role: 'admin',
      favoriteMeetings: ['m1'],
      fcmTokens: ['t1'],
      sponsorSettings,
      privacySettings: {allowDirectMessages: false},
    });
  });

  it('converts raw-document Timestamps and reads adminGroups/subscriptionTier', async () => {
    const {payload} = await mapped({
      uid: UID,
      sobrietyStartDate: ts('2019-05-05T00:00:00.000Z'),
      subscriptionValidUntil: ts('2030-01-01T00:00:00.000Z'),
      subscriptionTier: 'plus',
      adminGroups: ['g9'],
    });

    expect(payload).toMatchObject({
      sobrietyStartDate: '2019-05-05T00:00:00.000Z',
      subscriptionValidUntil: '2030-01-01T00:00:00.000Z',
      subscriptionTier: 'plus',
      adminGroups: ['g9'],
    });
  });

  it('prefers recoveryDate over sobrietyStartDate when both keys exist', async () => {
    const {payload} = await mapped({
      uid: UID,
      recoveryDate: undefined,
      sobrietyStartDate: ts('2019-05-05T00:00:00.000Z'),
    });
    // As-is: the `'recoveryDate' in user` check wins even when the value is
    // undefined, so the Timestamp field is ignored.
    expect(payload.sobrietyStartDate).toBeNull();
  });

  it('keeps only known notification keys, plus groupChatMentions and allowPushNotifications when set', async () => {
    const {payload} = await mapped({
      uid: UID,
      notificationSettings: {
        meetings: false,
        announcements: false,
        celebrations: false,
        groupChatMentions: false,
        allowPushNotifications: false,
        sponsorship: false,
        dailyReflections: false,
      },
    });
    // As-is: sponsorship and dailyReflections are dropped by the mapping.
    expect(payload.notificationSettings).toEqual({
      meetings: false,
      announcements: false,
      celebrations: false,
      groupChatMentions: false,
      allowPushNotifications: false,
    });
  });

  it('drops privacySettings keys other than allowDirectMessages', async () => {
    const {payload} = await mapped({
      uid: UID,
      privacySettings: {sponsorship: false, allowDirectMessages: true},
    });
    // As-is: privacySettings.sponsorship never reaches the slice.
    expect(payload.privacySettings).toEqual({allowDirectMessages: true});
  });

  it('returns null for a user without a uid', async () => {
    const {payload, store} = await mapped({email: 'x@example.test'});
    expect(payload).toBeNull();
    expect(entity(store)).toBeUndefined();
  });

  it('treats null-valued optional fields as defaults', async () => {
    const {payload} = await mapped({
      uid: UID,
      photoUrl: null,
      fcmTokens: null,
      phoneNumber: null,
      subscriptionTier: null,
      notificationSettings: null,
      privacySettings: null,
    });
    expect(payload).toMatchObject({
      photoURL: null,
      fcmTokens: [],
      phoneNumber: null,
      subscriptionTier: 'free',
      notificationSettings: {
        meetings: true,
        announcements: true,
        celebrations: true,
      },
      privacySettings: {allowDirectMessages: true},
    });
  });
});
