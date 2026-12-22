import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  limit as queryLimit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '@react-native-firebase/firestore';

export interface GratitudeEntry {
  date: string; // YYYY-MM-DD (UTC)
  entries: string[]; // 1–3 items
  createdAt: number; // Unix ms
}

export interface StreakData {
  currentStreak: number;
  longestStreak: number;
  lastCheckIn: string | null; // YYYY-MM-DD (UTC) or null
  checkInDates: string[]; // last 30 days YYYY-MM-DD (UTC)
}

const user = (uid: string) => doc(getFirestore(), 'users', uid);

const gratitudeEntries = (uid: string) =>
  collection(getFirestore(), 'users', uid, 'gratitudeEntries');

/** createdAt in ms when it is a Timestamp, else `fallback`. */
const toEntry = (
  id: string,
  data: Record<string, any>,
  fallback: number,
): GratitudeEntry => ({
  date: id,
  entries: (data.entries as string[]) ?? [],
  createdAt:
    typeof data.createdAt?.toMillis === 'function'
      ? data.createdAt.toMillis()
      : fallback,
});

/**
 * Engagement model — Firestore data access for the gratitude journal
 * (`users/{uid}/gratitudeEntries/{YYYY-MM-DD}`) and the check-in streak
 * (the `streakData` field of `users/{uid}`). Slices must not call Firestore
 * directly. Errors propagate unchanged.
 */
export class EngagementModel {
  /**
   * The entry for `date`, or null if missing. A createdAt that is not a
   * Timestamp reads as now.
   */
  static async getGratitudeEntry(
    uid: string,
    date: string,
  ): Promise<GratitudeEntry | null> {
    const entryDoc = await getDoc(doc(gratitudeEntries(uid), date));
    if (!entryDoc.exists()) {
      return null;
    }
    return toEntry(entryDoc.id, entryDoc.data()!, Date.now());
  }

  /**
   * The newest `limit` entries by date (document id). A createdAt that is
   * not a Timestamp reads as 0.
   */
  static async getRecentGratitudeEntries(
    uid: string,
    limit: number,
  ): Promise<GratitudeEntry[]> {
    const snapshot = await getDocs(
      query(
        gratitudeEntries(uid),
        orderBy(documentId(), 'desc'),
        queryLimit(limit),
      ),
    );
    return snapshot.docs.map(entryDoc =>
      toEntry(entryDoc.id, entryDoc.data(), 0),
    );
  }

  /** Overwrites the entry for `date`, stamped with the server time. */
  static async saveGratitudeEntry(
    uid: string,
    date: string,
    entries: string[],
  ): Promise<void> {
    await setDoc(doc(gratitudeEntries(uid), date), {
      entries,
      createdAt: serverTimestamp(),
    });
  }

  /** The stored streak as is, or null for a missing user or streak. */
  static async getStreak(uid: string): Promise<StreakData | null> {
    const userDoc = await getDoc(user(uid));
    if (!userDoc.exists()) {
      return null;
    }
    const data = userDoc.data()!;
    if (!data.streakData) {
      return null;
    }
    return data.streakData as StreakData;
  }

  /** Replaces the streak; fails if the user document does not exist. */
  static async setStreak(uid: string, streakData: StreakData): Promise<void> {
    await updateDoc(user(uid), {streakData});
  }
}
