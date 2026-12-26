/**
 * Pure logic for MyRecoveryJourneyScreen: the sobriety count, step work,
 * gratitude heatmap and meeting buckets built from the screen's four reads,
 * plus the display formatters. Local-time calls use the device zone.
 */

// Standard sobriety milestones in days
export const MILESTONES_DAYS: {days: number; label: string}[] = [
  {days: 30, label: '30d'},
  {days: 60, label: '60d'},
  {days: 90, label: '90d'},
  {days: 180, label: '180d'},
  {days: 365, label: '1yr'},
  {days: 730, label: '2yr'},
  {days: 1095, label: '3yr'},
];

export interface JourneyData {
  sobrietyDays: number;
  sobrietyStartDate: Date | null;
  checkInStreak: {currentStreak: number; longestStreak: number};
  meetingsThisYear: number;
  meetingsTotal: number;
  meetingsByMonth: {month: string; count: number}[];
  currentStep: number;
  totalSteps: number;
  stepStartDate: Date | null;
  gratitudeEntriesThisYear: number;
  gratitudeLastEntry: string | null;
  gratitudeHeatmap: boolean[]; // 84 days (12 weeks) of booleans
}

export const getMonthLabel = (date: Date): string => {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0',
  )}`;
};

/** Days sober (whole elapsed days, never negative) and the start date. */
export function sobrietyFrom(userData: Record<string, any>, now: Date) {
  let sobrietyDays = 0;
  let sobrietyStartDate: Date | null = null;

  if (userData.sobrietyStartDate) {
    sobrietyStartDate = userData.sobrietyStartDate.toDate
      ? userData.sobrietyStartDate.toDate()
      : new Date(userData.sobrietyStartDate);
    const diffMs = now.getTime() - sobrietyStartDate!.getTime();
    sobrietyDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  }
  return {sobrietyDays, sobrietyStartDate};
}

export function checkInStreakFrom(userData: Record<string, any>) {
  return {
    currentStreak: userData.checkInStreak?.currentStreak || 0,
    longestStreak: userData.checkInStreak?.longestStreak || 0,
  };
}

export function stepWorkFrom(stepData: Record<string, any>) {
  const currentStep = stepData.currentStep || 0;
  const totalSteps = 12;
  let stepStartDate: Date | null = null;
  if (stepData.stepStartDate) {
    stepStartDate = stepData.stepStartDate.toDate
      ? stepData.stepStartDate.toDate()
      : new Date(stepData.stepStartDate);
  }
  return {currentStep, totalSteps, stepStartDate};
}

/** Entry count, newest entry and the 84-day heatmap (oldest first). */
export function gratitudeFrom(gratitudeDates: Set<string>, now: Date) {
  const gratitudeEntriesThisYear = gratitudeDates.size;

  // Gratitude last entry
  const sortedDates = Array.from(gratitudeDates).sort().reverse();
  const gratitudeLastEntry = sortedDates.length > 0 ? sortedDates[0] : null;

  // Gratitude heatmap: last 84 days
  const heatmapDays = 84;
  const gratitudeHeatmap: boolean[] = [];
  for (let i = heatmapDays - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
      2,
      '0',
    )}-${String(d.getDate()).padStart(2, '0')}`;
    gratitudeHeatmap.push(gratitudeDates.has(key));
  }
  return {gratitudeEntriesThisYear, gratitudeLastEntry, gratitudeHeatmap};
}

/** Meetings counted per month label, from each record's `scheduledAt`. */
export function meetingsByMonthMapFrom(scheduledAts: any[]) {
  const meetingsByMonthMap: Record<string, number> = {};
  scheduledAts.forEach(scheduledAt => {
    const scheduled = scheduledAt?.toDate
      ? scheduledAt.toDate()
      : new Date(scheduledAt);
    const monthLabel = getMonthLabel(scheduled);
    meetingsByMonthMap[monthLabel] = (meetingsByMonthMap[monthLabel] || 0) + 1;
  });
  return meetingsByMonthMap;
}

/** The last 6 months of meeting counts, oldest first. */
export function lastSixMonths(
  meetingsByMonthMap: Record<string, number>,
  now: Date,
) {
  const meetingsByMonth: {month: string; count: number}[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const label = getMonthLabel(d);
    meetingsByMonth.push({
      month: label,
      count: meetingsByMonthMap[label] || 0,
    });
  }
  return meetingsByMonth;
}

export const formatSobrietyDate = (date: Date | null): string => {
  if (!date) return '';
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
};

export const formatMonthShort = (label: string): string => {
  const [year, month] = label.split('-');
  const d = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
  return d.toLocaleString('en-US', {month: 'short'});
};

export const getStepStartDaysAgo = (date: Date | null): string => {
  if (!date) return '';
  const diff = Math.floor(
    (new Date().getTime() - date.getTime()) / (1000 * 60 * 60 * 24),
  );
  return `${diff} days ago`;
};
