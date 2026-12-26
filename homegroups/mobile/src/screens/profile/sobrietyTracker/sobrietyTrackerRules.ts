import {MILESTONES} from './milestones';

const MINUTE_MS = 1000 * 60;
const HOUR_MS = MINUTE_MS * 60;
const DAY_MS = HOUR_MS * 24;

export interface Elapsed {
  days: number;
  hours: number;
  minutes: number;
}

/** Whole days since `start`, plus the leftover whole hours and minutes. */
export function elapsedSince(start: string, now: Date): Elapsed {
  const diffMs = now.getTime() - new Date(start).getTime();
  return {
    days: Math.floor(diffMs / DAY_MS),
    hours: Math.floor((diffMs % DAY_MS) / HOUR_MS),
    minutes: Math.floor((diffMs % HOUR_MS) / MINUTE_MS),
  };
}

/**
 * The last milestone reached. Before the first one is reached this is still
 * the first milestone (index 0), not "none".
 */
export function currentMilestoneIndexFor(days: number): number {
  for (let i = MILESTONES.length - 1; i >= 0; i--) {
    if (days >= MILESTONES[i].days) {
      return i;
    }
  }
  return 0;
}

export const hasNextMilestone = (currentIndex: number) =>
  currentIndex < MILESTONES.length - 1;

/** The milestone after `currentIndex`, or the last one once it is reached. */
export const nextMilestoneIndexFor = (currentIndex: number) =>
  hasNextMilestone(currentIndex) ? currentIndex + 1 : currentIndex;

/**
 * The share of the gap between the current and next milestones covered so
 * far. Unclamped: before the first milestone it is negative.
 */
export function progressBetween(
  days: number,
  currentIndex: number,
  nextIndex: number,
): number {
  const currentMilestoneDays = MILESTONES[currentIndex].days;
  const nextMilestoneDays = MILESTONES[nextIndex].days;
  return (
    (days - currentMilestoneDays) / (nextMilestoneDays - currentMilestoneDays)
  );
}

/** True on the exact day the current milestone is reached. */
export const isMilestoneDay = (days: number, currentIndex: number) =>
  days === MILESTONES[currentIndex].days;

/** Roughly $10 a day saved. */
export const moneySavedFor = (days: number) => days * 10;

export const healthPercentFor = (days: number) =>
  Math.min(100, Math.floor(days / 3));

export const energyPercentFor = (days: number) =>
  Math.min(100, Math.floor(days / 2));

/** The medallion row's x offset for a medallion: half a screen per step. */
export const medallionOffset = (index: number, windowWidth: number) =>
  index * windowWidth * 0.5;
