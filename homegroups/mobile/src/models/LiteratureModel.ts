import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  where,
} from '@react-native-firebase/firestore';
import type {
  GroupLiteratureBookmarkDocument,
  LiteratureIndexDocument,
} from '../types/schema';

/** Firestore caps `in` queries at 10 values. */
const IN_BATCH = 10;

const index = () => collection(getFirestore(), 'literature_index');

/**
 * Literature model — Firestore data access for `literature_index`,
 * `groups/{groupId}/literatureBookmarks` and the `savedLiteratureIds` field
 * of `users/{uid}`. Slices must not call Firestore directly. Errors
 * propagate unchanged.
 */
export class LiteratureModel {
  /**
   * Up to 50 approved items by save count, optionally narrowed to a
   * program and then a tag (both filters follow the limit). The doc id
   * wins over any stored `id`.
   */
  static async getApproved(filters?: {
    program?: string;
    tag?: string;
  }): Promise<LiteratureIndexDocument[]> {
    let indexQuery = query(
      index(),
      where('isApproved', '==', true),
      orderBy('saveCount', 'desc'),
      limit(50),
    );
    if (filters?.program) {
      indexQuery = query(indexQuery, where('program', '==', filters.program));
    }
    if (filters?.tag) {
      indexQuery = query(
        indexQuery,
        where('tags', 'array-contains', filters.tag),
      );
    }
    const snap = await getDocs(indexQuery);
    return snap.docs.map((itemDoc: any) => ({
      ...itemDoc.data(),
      id: itemDoc.id,
    })) as LiteratureIndexDocument[];
  }

  /**
   * The index items with these ids, looked up in sequential batches of 10.
   * Ids without a document are skipped.
   */
  static async getByIds(ids: string[]): Promise<LiteratureIndexDocument[]> {
    const items: LiteratureIndexDocument[] = [];
    for (let i = 0; i < ids.length; i += IN_BATCH) {
      const batch = ids.slice(i, i + IN_BATCH);
      const snap = await getDocs(
        query(index(), where('__name__', 'in', batch)),
      );
      snap.docs.forEach((itemDoc: any) => {
        items.push({
          ...itemDoc.data(),
          id: itemDoc.id,
        } as LiteratureIndexDocument);
      });
    }
    return items;
  }

  /** The literature ids a user saved (`users/{uid}.savedLiteratureIds`). */
  static async getSavedIds(uid: string): Promise<string[]> {
    const userDoc = await getDoc(doc(getFirestore(), 'users', uid));
    return userDoc.data()?.savedLiteratureIds || [];
  }

  /** A group's bookmarks, as stored (without their doc ids). */
  static async getGroupBookmarks(
    groupId: string,
  ): Promise<GroupLiteratureBookmarkDocument[]> {
    const snap = await getDocs(
      collection(getFirestore(), 'groups', groupId, 'literatureBookmarks'),
    );
    return snap.docs.map((bookmarkDoc: any) =>
      bookmarkDoc.data(),
    ) as GroupLiteratureBookmarkDocument[];
  }
}
