import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  setDoc,
  Timestamp,
  where,
} from '@react-native-firebase/firestore';
import type {GroupResourceDocument} from '../types/schema';

const resources = (groupId: string) =>
  collection(getFirestore(), 'groups', groupId, 'resources');

/** A resource document before its createdAt/updatedAt stamps. */
export type NewGroupResource = Omit<
  GroupResourceDocument,
  'createdAt' | 'updatedAt'
>;

/**
 * Group resource model — Firestore data access for
 * `groups/{groupId}/resources`, plus the uploader-name lookup the resource
 * documents denormalize. Slices must not call Firestore directly. Errors
 * propagate unchanged.
 */
export class GroupResourceModel {
  /** Active resources of a group, newest first; the doc id wins over data. */
  static async getActive(groupId: string): Promise<GroupResourceDocument[]> {
    const snap = await getDocs(
      query(
        resources(groupId),
        where('isActive', '==', true),
        orderBy('createdAt', 'desc'),
      ),
    );
    return snap.docs.map(resourceDoc => ({
      ...resourceDoc.data(),
      id: resourceDoc.id,
    })) as GroupResourceDocument[];
  }

  /**
   * A fresh id for an uploaded file. Drawn from a `_temp` collection
   * (never written) rather than from the resources collection.
   */
  static newUploadId(): string {
    return doc(collection(getFirestore(), '_temp')).id;
  }

  /** A fresh resource id in the group's resources collection. */
  static newId(groupId: string): string {
    return doc(resources(groupId)).id;
  }

  /** The stored displayName of a user, if any (the uploader's). */
  static async getUploaderDisplayName(
    uid: string,
  ): Promise<string | undefined> {
    const userDoc = await getDoc(doc(getFirestore(), 'users', uid));
    return userDoc.data()?.displayName;
  }

  /**
   * Writes `resource` to `groups/{groupId}/resources/{id}`, stamping
   * createdAt and updatedAt with the same Timestamp.now(), and returns the
   * written document.
   */
  static async create(
    resource: NewGroupResource,
  ): Promise<GroupResourceDocument> {
    const now = Timestamp.now();
    const document = {...resource, createdAt: now, updatedAt: now};
    await setDoc(doc(resources(resource.groupId), resource.id), document);
    return document;
  }
}
