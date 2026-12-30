import {
  collection,
  getDocs,
  getFirestore,
  limit as queryLimit,
  query,
  where,
} from '@react-native-firebase/firestore';
import type {HomeGroup} from '../types';
import type {GroupDocument} from '../types/schema';
import {GroupModel} from './GroupModel';

/**
 * Group search reads that GroupModel (already past the file-size limit) does
 * not hold. Slices must not call Firestore directly. Errors propagate
 * unchanged.
 */
export class GroupSearchModel {
  /**
   * Groups whose `city` is exactly `city`, at most `limit`, mapped through
   * GroupModel.fromFirestore. An indexed equality query, not a scan.
   */
  static async getByCity(city: string, limit: number): Promise<HomeGroup[]> {
    const snapshot = await getDocs(
      query(
        collection(getFirestore(), 'groups'),
        where('city', '==', city),
        queryLimit(limit),
      ),
    );
    return snapshot.docs.map(doc =>
      GroupModel.fromFirestore({
        id: doc.id,
        data: () => doc.data() as GroupDocument,
      }),
    );
  }
}
