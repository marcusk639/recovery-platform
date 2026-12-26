import {useEffect, useRef, useState} from 'react';
import {Animated} from 'react-native';
import {MILESTONES} from './milestones';
import type {MilestoneConfig} from './milestones';
import {
  currentMilestoneIndexFor,
  elapsedSince,
  hasNextMilestone,
  isMilestoneDay,
  nextMilestoneIndexFor,
  progressBetween,
} from './sobrietyTrackerRules';

/** How long the progress bar takes to fill. */
const PROGRESS_ANIMATION_MS = 1500;
/** The pause before the milestone-day celebration opens. */
const CELEBRATION_DELAY_MS = 500;

/**
 * Sobriety time, the current and next milestones, the progress bar's animated
 * value and the milestone-day celebration, all computed from the start date.
 *
 * Recomputes only when the start date changes, against the clock at that
 * moment; it does not tick.
 */
export function useSobrietyProgress(
  sobrietyStartDate: string | null | undefined,
) {
  const [sobrietyDays, setSobrietyDays] = useState(0);
  const [sobrietyHours, setSobrietyHours] = useState(0);
  const [sobrietyMinutes, setSobrietyMinutes] = useState(0);
  const [currentMilestoneIndex, setCurrentMilestoneIndex] = useState(0);
  const [nextMilestoneIndex, setNextMilestoneIndex] = useState(1);
  const [showCelebration, setShowCelebration] = useState(false);
  const [newMilestone, setNewMilestone] = useState<MilestoneConfig | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  // The celebration's animation placeholder never attaches this ref, so it
  // stays null; kept so a real animation can be dropped in.
  const confettiRef = useRef<any>(null);
  const progressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (sobrietyStartDate) {
      const {days, hours, minutes} = elapsedSince(
        sobrietyStartDate,
        new Date(),
      );
      setSobrietyDays(days);
      setSobrietyHours(hours);
      setSobrietyMinutes(minutes);

      const currentIndex = currentMilestoneIndexFor(days);
      const nextIndex = nextMilestoneIndexFor(currentIndex);
      setCurrentMilestoneIndex(currentIndex);
      setNextMilestoneIndex(nextIndex);

      if (hasNextMilestone(currentIndex)) {
        Animated.timing(progressAnim, {
          toValue: progressBetween(days, currentIndex, nextIndex),
          duration: PROGRESS_ANIMATION_MS,
          useNativeDriver: false,
        }).start();
      } else {
        progressAnim.setValue(1);
      }

      // In a real app, you'd check this against last login or use a database
      // flag rather than the day count alone.
      if (isMilestoneDay(days, currentIndex)) {
        setNewMilestone(MILESTONES[currentIndex]);
        setTimeout(() => {
          setShowCelebration(true);
          if (confettiRef.current) {
            confettiRef.current.play();
          }
        }, CELEBRATION_DELAY_MS);
      }
    }

    setLoading(false);
  }, [sobrietyStartDate, progressAnim]);

  return {
    loading,
    sobrietyDays,
    sobrietyHours,
    sobrietyMinutes,
    currentMilestoneIndex,
    nextMilestoneIndex,
    progressAnim,
    showCelebration,
    newMilestone,
    confettiRef,
    closeCelebration: () => setShowCelebration(false),
  };
}
