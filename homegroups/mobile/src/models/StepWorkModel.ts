import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  Timestamp,
} from '@react-native-firebase/firestore';
import type {
  CompletedStep,
  StepNoteDocument,
  StepProgressDocument,
} from '../types/schema';

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const progressDoc = (uid: string) =>
  doc(collection(getFirestore(), 'users', uid, 'stepProgress'), 'current');

const notes = (uid: string) =>
  collection(getFirestore(), 'users', uid, 'stepNotes');

/**
 * Step work model — Firestore data access for
 * `users/{uid}/stepProgress/current` (a singleton) and
 * `users/{uid}/stepNotes/{step}`. Slices must not call Firestore directly.
 * Errors propagate unchanged.
 */
export class StepWorkModel {
  /** The progress singleton with defaults applied, or null if missing. */
  static async getProgress(uid: string): Promise<StepProgressDocument | null> {
    const snap = await getDoc(progressDoc(uid));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data()!;
    return {
      currentStep: data.currentStep ?? 1,
      startedAt: data.startedAt,
      completedSteps: data.completedSteps ?? [],
      sponsorId: data.sponsorId,
      allowSponsorAccess: data.allowSponsorAccess ?? false,
    } as StepProgressDocument;
  }

  /**
   * Sets the current step, creating the singleton (started now, nothing
   * completed, sponsor access off) when it is missing. Read-then-write,
   * not a transaction.
   */
  static async setCurrentStep(uid: string, step: number): Promise<void> {
    const ref = progressDoc(uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        currentStep: step,
        startedAt: Timestamp.now(),
        completedSteps: [],
        allowSponsorAccess: false,
      });
    } else {
      await setDoc(ref, {currentStep: step}, {merge: true});
    }
  }

  /**
   * Records `step` as completed now (whole days since `startedAt`, floored
   * at 0), advances to the next step (capped at 12) and restarts the clock.
   */
  static async completeStep(
    uid: string,
    step: number,
    startedAt: Timestamp | null,
  ): Promise<{completedStep: CompletedStep; nextStep: number}> {
    const now = Timestamp.now();
    const nowDate = now.toDate();
    const startDate = startedAt ? startedAt.toDate() : nowDate;
    const durationDays = Math.max(
      0,
      Math.floor((nowDate.getTime() - startDate.getTime()) / MS_PER_DAY),
    );
    const completedStep: CompletedStep = {step, completedAt: now, durationDays};
    const nextStep = Math.min(step + 1, 12);

    await setDoc(
      progressDoc(uid),
      {
        currentStep: nextStep,
        completedSteps: arrayUnion(completedStep),
        startedAt: now, // reset startedAt for the new step
      },
      {merge: true},
    );
    return {completedStep, nextStep};
  }

  /** Merges a note into `stepNotes/{step}`, stamped now; returns it. */
  static async saveNote(
    uid: string,
    step: number,
    content: string,
    isPrivate: boolean,
  ): Promise<StepNoteDocument> {
    const note: StepNoteDocument = {
      step,
      content,
      isPrivate,
      updatedAt: Timestamp.now(),
    };
    await setDoc(doc(notes(uid), String(step)), note, {merge: true});
    return note;
  }

  /** Every note of a user, keyed by its stored `step` field, with defaults. */
  static async getNotes(
    uid: string,
  ): Promise<Record<number, StepNoteDocument>> {
    const snap = await getDocs(notes(uid));
    const result: Record<number, StepNoteDocument> = {};
    snap.docs.forEach(noteDoc => {
      const data = noteDoc.data();
      result[data.step] = {
        step: data.step,
        content: data.content ?? '',
        updatedAt: data.updatedAt,
        isPrivate: data.isPrivate ?? true,
      };
    });
    return result;
  }
}
