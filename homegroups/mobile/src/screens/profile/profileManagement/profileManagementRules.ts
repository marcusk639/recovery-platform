/**
 * Pure rules for ProfileManagementScreen. formatDateForDisplay,
 * calculateSobrietyTime and formatPhoneNumber duplicate the ones #402 moved
 * into profileScreen/profileRules.ts, so the two PRs touch no shared file;
 * merge them once both land.
 */

export const PRIVACY_POLICY_URL = 'https://homegroups-app.com/privacy';
export const TERMS_OF_SERVICE_URL = 'https://homegroups-app.com/terms';

/** The slice of the user document this screen reads. */
export type ProfileSource = {
  displayName?: string | null;
  photoURL?: string | null;
  phoneNumber?: string | null;
  sobrietyStartDate?: string | null;
  showSobrietyDate?: boolean;
  showPhoneNumber?: boolean;
  privacySettings?: {allowDirectMessages?: boolean} | null;
  notificationSettings?: NotificationFlags | null;
};

export type NotificationFlags = {
  meetings?: boolean;
  announcements?: boolean;
  celebrations?: boolean;
  dailyReflections?: boolean;
};

export type NotificationForm = Required<NotificationFlags>;

const DAY_MS = 1000 * 60 * 60 * 24;

export function formatDateForDisplay(dateString: string): string {
  if (!dateString) {
    return 'Not set';
  }
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch (error) {
    return dateString;
  }
}

const plural = (count: number, unit: string) =>
  `${count} ${count === 1 ? unit : `${unit}s`}`;

/**
 * "1 year, 2 months, 3 days". Months are 30 days and years 365; the day
 * figure is total days mod 30, not what is left after years and months. A
 * future date counts the same as a past one; a malformed one reads "NaN days".
 */
export function calculateSobrietyTime(
  dateString: string,
  now: Date = new Date(),
): string {
  if (!dateString) {
    return '';
  }
  try {
    const recoveryDate = new Date(dateString);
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

/** A stored name of the form "X." was saved with "first initial only". */
export function isInitialOnlyName(displayName?: string | null): boolean {
  return Boolean(
    displayName && displayName.length === 2 && displayName.endsWith('.'),
  );
}

/** The picked date as YYYY-MM-DD, taken from its UTC calendar date. */
export function toDateOnly(date: Date): string {
  return date.toISOString().split('T')[0];
}

/** What Save Date sends: null when cleared, a Date, or invalid. */
export function recoveryDateToSave(
  recoveryDate: string,
): {valid: true; date: Date | null} | {valid: false} {
  const date = recoveryDate ? new Date(recoveryDate) : null;
  if (date && isNaN(date.getTime())) {
    return {valid: false};
  }
  return {valid: true, date};
}

/**
 * Whether the form differs from the stored settings. dailyReflections treats
 * a missing value as on; the other three compare against the raw stored
 * value, so a missing one always counts as a change.
 */
export function notificationSettingsChanged(
  form: NotificationForm,
  stored: NotificationFlags | null | undefined,
): boolean {
  const current = stored || {};
  return (
    form.meetings !== current.meetings ||
    form.announcements !== current.announcements ||
    form.celebrations !== current.celebrations ||
    form.dailyReflections !== (current.dailyReflections !== false)
  );
}

/**
 * The rejection's message, else the fallback. Redux thunks here reject with a
 * plain string, which has no message, so those show the fallback.
 */
export function errorMessage(error: unknown, fallback: string): string {
  return (error as {message?: string}).message || fallback;
}

/** Case-insensitive, untrimmed: a stray space is a mismatch. */
export function emailMatches(typed: string, accountEmail: string): boolean {
  return typed.toLowerCase() === accountEmail.toLowerCase();
}

export type ExportedUserData = {
  user: {displayName: string | null; email: string | undefined};
  groups: unknown[];
  messages: {directMessageCount: number; groupChatMessageCount: number};
  sponsorships: unknown[];
  meetings: {favoritedMeetingIds: string[]};
  treasury: {transactionCount: number};
};

export function exportSummary(data: ExportedUserData): string {
  return [
    `Name: ${data.user.displayName || 'Not set'}`,
    `Email: ${data.user.email || 'Not set'}`,
    `Groups: ${data.groups.length}`,
    `Direct Messages Sent: ${data.messages.directMessageCount}`,
    `Group Chat Messages: ${data.messages.groupChatMessageCount}`,
    `Sponsorships: ${data.sponsorships.length}`,
    `Favorited Meetings: ${data.meetings.favoritedMeetingIds.length}`,
    `Treasury Transactions: ${data.treasury.transactionCount}`,
  ].join('\n');
}

/** The Personal Information drafts a user document starts the form with. */
export function personalValuesFrom(
  userData: ProfileSource,
  authPhoneNumber?: string | null,
) {
  return {
    displayName: userData.displayName || '',
    phoneNumber: userData.phoneNumber || authPhoneNumber || '',
    recoveryDate: userData.sobrietyStartDate || '',
    initialOnly: isInitialOnlyName(userData.displayName),
  };
}

/** The privacy and notification switches a user document starts with. */
export function settingsValuesFrom(userData: ProfileSource) {
  const notifications = userData.notificationSettings;
  return {
    showRecoveryDate: userData.showSobrietyDate ?? false,
    showPhoneNumber: userData.showPhoneNumber ?? false,
    allowDirectMessages:
      userData.privacySettings?.allowDirectMessages !== false,
    meetings: notifications?.meetings !== false,
    announcements: notifications?.announcements !== false,
    celebrations: notifications?.celebrations !== false,
    dailyReflections: notifications?.dailyReflections !== false,
  };
}
