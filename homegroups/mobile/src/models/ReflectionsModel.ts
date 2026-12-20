import firestore from '@react-native-firebase/firestore';
import type {
  DailyReflectionDocument,
  GroupDailyThoughtDocument,
} from '../types/schema';

/**
 * Reflections model — Firestore data access for the shared daily
 * reflections (`daily_reflections/{NNN}`) and each group's daily thought
 * (`groups/{groupId}/dailyThoughts/{YYYY-MM-DD}`). Slices must not call
 * Firestore directly. Errors propagate unchanged.
 */
export class ReflectionsModel {
  /**
   * The reflection for a 1-based day of the year (stored under the
   * zero-padded id, e.g. `069`) with only its known fields, or null.
   */
  static async getDailyReflection(
    dayOfYear: number,
  ): Promise<DailyReflectionDocument | null> {
    const docId = dayOfYear.toString().padStart(3, '0');
    const snap = await firestore()
      .collection('daily_reflections')
      .doc(docId)
      .get();
    if (!snap.exists) {
      return null;
    }
    const data = snap.data()!;
    return {
      dayOfYear: data.dayOfYear,
      title: data.title,
      body: data.body,
      theme: data.theme,
      tags: data.tags,
      source: data.source,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    } as DailyReflectionDocument;
  }

  /** A group's thought for `date` with only its known fields, or null. */
  static async getGroupDailyThought(
    groupId: string,
    date: string,
  ): Promise<GroupDailyThoughtDocument | null> {
    const snap = await firestore()
      .collection('groups')
      .doc(groupId)
      .collection('dailyThoughts')
      .doc(date)
      .get();
    if (!snap.exists) {
      return null;
    }
    const data = snap.data()!;
    return {
      date: data.date,
      groupId: data.groupId,
      content: data.content,
      authorId: data.authorId,
      authorName: data.authorName,
      createdAt: data.createdAt,
    } as GroupDailyThoughtDocument;
  }
}
