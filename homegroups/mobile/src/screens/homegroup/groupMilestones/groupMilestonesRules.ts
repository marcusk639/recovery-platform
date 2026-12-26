/** Threshold array — used to populate the milestone picker */
export const MILESTONE_THRESHOLDS = [
  30, 60, 90, 180, 270, 365, 730, 1095, 1460, 1825,
];

export interface MilestoneRecord {
  days: number;
  chipGivenAt: string; // ISO string
  chipGivenBy: string;
  notes?: string;
}

export interface MilestoneDoc {
  memberId: string;
  userId: string;
  displayName: string;
  sobrietyDate: string;
  milestones: MilestoneRecord[];
  nextMilestoneDate?: string;
  nextMilestoneDays?: number;
}

export interface RecentRecord extends MilestoneRecord {
  memberId: string;
  displayName: string;
}

export interface MilestonesData {
  all: MilestoneDoc[];
  upcoming: MilestoneDoc[];
  recent: RecentRecord[];
}

export interface SharingMilestone {
  doc: MilestoneDoc;
  record: MilestoneRecord;
}

export const EMPTY_DATA: MilestonesData = {all: [], upcoming: [], recent: []};

export const formatDate = (isoStr: string): string => {
  const d = new Date(isoStr);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

export const getDaysLabel = (days: number): string => {
  const yearCount = Math.floor(days / 365);
  if (days >= 365) {
    return `${yearCount} ${yearCount === 1 ? 'Year' : 'Years'}`;
  }
  return `${days} Days`;
};

export const getDaysUntil = (isoStr: string): number => {
  const target = new Date(isoStr).getTime();
  const now = Date.now();
  return Math.max(0, Math.round((target - now) / (24 * 60 * 60 * 1000)));
};

/** The record form's date field for a member: their stored date as YYYY-MM-DD (UTC), or ''. */
export const sobrietyDateInputFor = (doc: MilestoneDoc): string => {
  if (doc.sobrietyDate) {
    const d = new Date(doc.sobrietyDate);
    return d.toISOString().split('T')[0];
  }
  return '';
};

export const cardFileName = (groupName: string, days: number): string =>
  `${groupName.replace(/[^a-z0-9]/gi, '_')}_${days}day_anniversary`;
