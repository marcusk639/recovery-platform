import type {HomeGroup} from '../../../types';

type TrialFlags = {isInTrial: boolean; isExpired: boolean; isActive: boolean};
type NamedMember = {userId: string; name?: string};

export function isSubscriptionActive(trial: TrialFlags): boolean {
  return (trial.isInTrial && !trial.isExpired) || trial.isActive;
}

export function isGroupAdmin(group: HomeGroup | undefined, uid: string) {
  return group?.admins?.includes(uid) || false;
}

/** The first member, in member-list order, who is one of the group's admins. */
export function firstAdminName(
  group: HomeGroup | undefined,
  members: NamedMember[],
): string | undefined {
  const adminUids = group?.admins || [];
  if (adminUids.length === 0) {
    return undefined;
  }
  const adminMember = members.find(m => adminUids.includes(m.userId));
  return adminMember?.name || undefined;
}

export function otherAdminGroups(
  adminGroups: (HomeGroup | undefined)[],
  groupId: string,
): HomeGroup[] {
  return adminGroups.filter(
    (g): g is HomeGroup => Boolean(g) && g!.id !== groupId,
  );
}

/** The current group is always included, so toggling it is a no-op. */
export function toggleGroupSelection(
  selected: string[],
  gId: string,
  currentGroupId: string,
): string[] {
  if (gId === currentGroupId) {
    return selected;
  }
  return selected.includes(gId)
    ? selected.filter(id => id !== gId)
    : [...selected, gId];
}

const ONE_HOUR_MS = 60 * 60 * 1000;

export function oneHourFromNow(now: number = Date.now()): Date {
  return new Date(now + ONE_HOUR_MS);
}

/** `base` moved to the picked day, keeping its time of day. */
export function withDate(base: Date, date: Date): Date {
  const updated = new Date(base);
  updated.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return updated;
}

/** `base` moved to the picked hour and minute, keeping its day. */
export function withTime(base: Date, time: Date): Date {
  const updated = new Date(base);
  updated.setHours(time.getHours(), time.getMinutes());
  return updated;
}

type CreateForm = {
  title: string;
  content: string;
  isScheduled: boolean;
  scheduledFor: Date;
};

/** The validation message for the create form, or null when it is valid. */
export function createFormError(form: CreateForm, now: Date): string | null {
  if (!form.title.trim() || !form.content.trim()) {
    return 'Please enter both a title and content.';
  }
  if (form.isScheduled && form.scheduledFor <= now) {
    return 'Scheduled time must be in the future';
  }
  return null;
}

export function formatPostedDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** The plural suffix for a count: "" for exactly one, "s" otherwise. */
export function plural(count: number): string {
  return count !== 1 ? 's' : '';
}
