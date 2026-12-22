import firestore from '@react-native-firebase/firestore';
import {GroupDocument, IntergroupDocument} from '../types/schema';

/**
 * Domain-level `Intergroup` type as exposed to the app layer. Mirrors
 * `IntergroupDocument` but with the `id` ensured as a top-level field.
 */
export type Intergroup = IntergroupDocument;

/** A group document with its id; a stored `id` field wins over the doc id. */
export type AffiliatedGroup = GroupDocument & {id: string};

const intergroups = () => firestore().collection('intergroups');

/**
 * Intergroup model — Firestore data access for the `intergroups` collection
 * and the group-to-intergroup links (`groups/{id}.orgId`, the affiliated
 * groups). Slices must not call Firestore directly. Errors propagate
 * unchanged.
 *
 * `getMyIntergroups` is still a stub.
 */
export class IntergroupModel {
  /**
   * Get an intergroup by ID.
   * @param intergroupId Document ID under the `intergroups` collection.
   * @returns The intergroup (a stored `id` field wins over the doc id), or
   * null if not found.
   */
  static async getIntergroup(intergroupId: string): Promise<Intergroup | null> {
    const snap = await intergroups().doc(intergroupId).get();
    if (!snap.exists) {
      return null;
    }
    return {id: snap.id, ...snap.data()} as Intergroup;
  }

  /**
   * The groups with the given ids, read with sequential `in` queries of at
   * most ten ids each (Firestore's limit), in query-result order.
   */
  static async getGroupsByIds(groupIds: string[]): Promise<AffiliatedGroup[]> {
    const groups: AffiliatedGroup[] = [];
    for (let i = 0; i < groupIds.length; i += 10) {
      const batch = groupIds.slice(i, i + 10);
      const snap = await firestore()
        .collection('groups')
        .where(firestore.FieldPath.documentId(), 'in', batch)
        .get();
      snap.docs.forEach(doc => {
        groups.push({id: doc.id, ...doc.data()} as AffiliatedGroup);
      });
    }
    return groups;
  }

  /**
   * Get all intergroups the given user is a member or admin of.
   * @param userId Firebase Auth UID.
   * @returns Array of intergroups the user belongs to. Empty if none.
   */
  // TODO: implement — query `intergroups` where `adminUids` contains userId,
  // and/or scan `intergroups/{id}/members/{userId}` membership docs.
  static async getMyIntergroups(userId: string): Promise<Intergroup[]> {
    // TODO: implement
    return [];
  }
}
