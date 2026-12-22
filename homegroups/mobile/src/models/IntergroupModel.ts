import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  query,
  where,
} from '@react-native-firebase/firestore';
import {GroupDocument, IntergroupDocument} from '../types/schema';

/**
 * Domain-level `Intergroup` type as exposed to the app layer. Mirrors
 * `IntergroupDocument` but with the `id` ensured as a top-level field.
 */
export type Intergroup = IntergroupDocument;

/** A group document with its id; a stored `id` field wins over the doc id. */
export type AffiliatedGroup = GroupDocument & {id: string};

const intergroups = () => collection(getFirestore(), 'intergroups');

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
    const snap = await getDoc(doc(intergroups(), intergroupId));
    if (!snap.exists()) {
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
      const snap = await getDocs(
        query(
          collection(getFirestore(), 'groups'),
          where(documentId(), 'in', batch),
        ),
      );
      snap.docs.forEach(groupSnap => {
        groups.push({id: groupSnap.id, ...groupSnap.data()} as AffiliatedGroup);
      });
    }
    return groups;
  }

  /** The intergroup a group belongs to (`groups/{id}.orgId`), if any. */
  static async getGroupOrgId(groupId: string): Promise<string | undefined> {
    const snap = await getDoc(doc(getFirestore(), 'groups', groupId));
    if (!snap.exists()) {
      return undefined;
    }
    return snap.data()?.orgId as string | undefined;
  }

  /** The intergroup's `brandingId`, if it exists and has one. */
  static async getBrandingId(
    intergroupId: string,
  ): Promise<string | undefined> {
    const snap = await getDoc(doc(intergroups(), intergroupId));
    if (!snap.exists()) {
      return undefined;
    }
    return snap.data()?.brandingId as string | undefined;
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
