import {logger} from '../../../utils/logger';

/** The slice of the user document the profile switches read. */
export type ProfileSettingsSource = {
  showSobrietyDate?: boolean;
  showPhoneNumber?: boolean;
  privacySettings?: {allowDirectMessages?: boolean} | null;
  notificationSettings?: {
    meetings?: boolean;
    announcements?: boolean;
    celebrations?: boolean;
    dailyReflections?: boolean;
  } | null;
  sponsorSettings?: {
    isAvailable?: boolean;
    requirements?: string[];
    bio?: string;
  };
};

export type PrivacySetting =
  | 'showSobrietyDate'
  | 'showPhoneNumber'
  | 'allowDirectMessages';

export type NotificationSetting =
  | 'meetings'
  | 'announcements'
  | 'celebrations'
  | 'dailyReflections';

const DAY_MS = 1000 * 60 * 60 * 24;
const DEFAULT_SPONSOR_REQUIREMENTS = ['30 days sober', 'Work the steps'];

export function formatSobrietyDateForDisplay(
  dateString?: string | null,
): string {
  if (!dateString) {
    return 'Not set';
  }
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
      return 'Invalid Date';
    }
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch (error) {
    logger.error('Formatting sobriety date', error);
    return dateString;
  }
}

const plural = (count: number, unit: string) =>
  `${count} ${count === 1 ? unit : `${unit}s`}`;

/**
 * "1 year, 2 months, 3 days". Months are 30 days and years 365; the day
 * figure is total days mod 30, not what is left after years and months.
 */
export function calculateSobrietyTime(
  dateString?: string | null,
  now: Date = new Date(),
): string {
  if (!dateString) {
    return '';
  }
  try {
    const recoveryDate = new Date(dateString);
    if (isNaN(recoveryDate.getTime())) {
      return '';
    }
    const diffTime = Math.abs(now.getTime() - recoveryDate.getTime());
    const diffDays = Math.floor(diffTime / DAY_MS);
    const years = Math.floor(diffDays / 365);
    const months = Math.floor((diffDays % 365) / 30);
    const days = diffDays % 30;
    const parts: string[] = [];
    if (years > 0) {
      parts.push(plural(years, 'year'));
    }
    if (months > 0) {
      parts.push(plural(months, 'month'));
    }
    if (days > 0 || (!years && !months)) {
      parts.push(plural(days, 'day'));
    }
    return parts.join(', ');
  } catch (error) {
    logger.error('Calculating sobriety time', error);
    return '';
  }
}

/** US numbers (10 digits) as (555) 555-5555; anything else unchanged. */
export function formatPhoneNumber(phone: string): string {
  if (!phone) {
    return 'Not set';
  }
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) {
    return `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(
      6,
    )}`;
  }
  return phone;
}

/** All three privacy flags, with `setting` negated from its stored value. */
export function buildPrivacyPayload(
  userData: ProfileSettingsSource,
  setting: PrivacySetting,
) {
  const current = {
    showSobrietyDate: userData.showSobrietyDate ?? false,
    showPhoneNumber: userData.showPhoneNumber ?? false,
    allowDirectMessages: userData.privacySettings?.allowDirectMessages ?? true,
  };
  return {...current, [setting]: !current[setting]};
}

/** All four notification flags, with `setting` set to `value`. */
export function buildNotificationPayload(
  userData: ProfileSettingsSource | null | undefined,
  setting: NotificationSetting,
  value: boolean,
) {
  const stored = userData?.notificationSettings;
  return {
    meetings: stored?.meetings ?? true,
    announcements: stored?.announcements ?? true,
    celebrations: stored?.celebrations ?? true,
    dailyReflections: stored?.dailyReflections ?? true,
    [setting]: value,
  };
}

export function buildSponsorPayload(
  userData: ProfileSettingsSource | null | undefined,
  isAvailable: boolean,
) {
  return {
    isAvailable,
    requirements:
      userData?.sponsorSettings?.requirements ?? DEFAULT_SPONSOR_REQUIREMENTS,
    bio: userData?.sponsorSettings?.bio ?? '',
  };
}

/** The [title, message] shown after a check-in. */
export function checkInAlert(result: {
  currentStreak: number;
  isNewDay: boolean;
}): [string, string] {
  if (!result.isNewDay) {
    return [
      'Already checked in',
      "You've already checked in today. See you tomorrow!",
    ];
  }
  return [
    `Day ${result.currentStreak}!`,
    result.currentStreak > 1
      ? `You're on a ${result.currentStreak}-day streak!`
      : 'Great start! Keep showing up.',
  ];
}

/**
 * The rejection's message, else the fallback. Redux thunks here reject with a
 * plain string, which has no message, so those show the fallback.
 */
export function errorMessage(error: unknown, fallback: string): string {
  return (error as {message?: string}).message || fallback;
}
