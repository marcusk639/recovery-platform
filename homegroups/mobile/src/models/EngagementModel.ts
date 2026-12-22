import firestore from '@react-native-firebase/firestore';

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

const user = (uid: string) => firestore().collection('users').doc(uid);

const gratitudeEntries = (uid: string) =>
  user(uid).collection('gratitudeEntries');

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
    const doc = await gratitudeEntries(uid).doc(date).get();
    if (!doc.exists) {
      return null;
    }
    return toEntry(doc.id, doc.data()!, Date.now());
  }

  /**
   * The newest `limit` entries by date (document id). A createdAt that is
   * not a Timestamp reads as 0.
   */
  static async getRecentGratitudeEntries(
    uid: string,
    limit: number,
  ): Promise<GratitudeEntry[]> {
    const snapshot = await gratitudeEntries(uid)
      .orderBy(firestore.FieldPath.documentId(), 'desc')
      .limit(limit)
      .get();
    return snapshot.docs.map(doc => toEntry(doc.id, doc.data(), 0));
  }

  /** Overwrites the entry for `date`, stamped with the server time. */
  static async saveGratitudeEntry(
    uid: string,
    date: string,
    entries: string[],
  ): Promise<void> {
    await gratitudeEntries(uid).doc(date).set({
      entries,
      createdAt: firestore.FieldValue.serverTimestamp(),
    });
  }

  /** The stored streak as is, or null for a missing user or streak. */
  static async getStreak(uid: string): Promise<StreakData | null> {
    const doc = await user(uid).get();
    if (!doc.exists) {
      return null;
    }
    const data = doc.data()!;
    if (!data.streakData) {
      return null;
    }
    return data.streakData as StreakData;
  }

  /** Replaces the streak; fails if the user document does not exist. */
  static async setStreak(uid: string, streakData: StreakData): Promise<void> {
    await user(uid).update({streakData});
  }
}
