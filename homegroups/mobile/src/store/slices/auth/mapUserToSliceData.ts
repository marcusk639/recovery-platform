import type {UserDocument, Timestamp} from '../../../types/schema';
import type {User} from '../../../types';
import type {UserData} from './authState';

export const mapUserToSliceData = (
  user: User | UserDocument | Partial<User> | null | undefined,
): UserData | null => {
  if (!user || !user.uid) return null;

  const photoUrl = ('photoUrl' in user ? user.photoUrl : null) ?? null;

  const sobrietyStartDateISO =
    ('recoveryDate' in user
      ? user.recoveryDate
      : 'sobrietyStartDate' in user && user.sobrietyStartDate
      ? (user.sobrietyStartDate as Timestamp).toDate().toISOString()
      : null) ?? null;

  const notificationSettingsData = user.notificationSettings ?? {};
  const privacySettingsData = user.privacySettings ?? {};

  const adminGroups = 'adminGroups' in user ? user.adminGroups : undefined;
  const subscriptionTier =
    ('subscriptionTier' in user ? user.subscriptionTier : 'free') ?? 'free';
  const subscriptionValidUntilISO =
    ('subscriptionValidUntil' in user && user.subscriptionValidUntil
      ? (user.subscriptionValidUntil as Timestamp).toDate().toISOString()
      : null) ?? null;
  const fcmTokens = ('fcmTokens' in user ? user.fcmTokens : []) ?? [];
  const phoneNumber = ('phoneNumber' in user ? user.phoneNumber : null) ?? null;

  return {
    id: user.uid,
    uid: user.uid,
    email: user.email ?? null,
    displayName: user.displayName ?? null,
    photoURL: photoUrl,
    homeGroups: user.homeGroups ?? [],
    adminGroups: adminGroups,
    phoneNumber: phoneNumber,
    showPhoneNumber: privacySettingsData.showPhoneNumber ?? false,
    showSobrietyDate: privacySettingsData.showRecoveryDate ?? false,
    sobrietyStartDate: sobrietyStartDateISO as string | null,
    subscriptionTier: subscriptionTier as 'free' | 'plus',
    subscriptionValidUntil: subscriptionValidUntilISO,
    role: user.role ?? 'user',
    favoriteMeetings: user.favoriteMeetings ?? [],
    notificationSettings: {
      meetings: notificationSettingsData.meetings ?? true,
      announcements: notificationSettingsData.announcements ?? true,
      celebrations: notificationSettingsData.celebrations ?? true,
      ...((notificationSettingsData as any).groupChatMentions !== undefined && {
        groupChatMentions: (notificationSettingsData as any).groupChatMentions,
      }),
      ...((notificationSettingsData as any).allowPushNotifications !==
        undefined && {
        allowPushNotifications: (notificationSettingsData as any)
          .allowPushNotifications,
      }),
    },
    privacySettings: {
      allowDirectMessages: privacySettingsData.allowDirectMessages ?? true,
    },
    fcmTokens: fcmTokens,
    sponsorSettings: user.sponsorSettings ?? {
      isAvailable: false,
      requirements: ['30 days sober', 'Working the steps'],
      bio: '',
    },
  };
};
