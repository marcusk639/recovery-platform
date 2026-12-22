import firestore from '@react-native-firebase/firestore';
import type {GroupResourceDocument} from '../types/schema';

const resources = (groupId: string) =>
  firestore().collection('groups').doc(groupId).collection('resources');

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
    const snap = await resources(groupId)
      .where('isActive', '==', true)
      .orderBy('createdAt', 'desc')
      .get();
    return snap.docs.map(doc => ({
      ...doc.data(),
      id: doc.id,
    })) as GroupResourceDocument[];
  }

  /**
   * A fresh id for an uploaded file. Drawn from a `_temp` collection
   * (never written) rather than from the resources collection.
   */
  static newUploadId(): string {
    return firestore().collection('_temp').doc().id;
  }

  /** A fresh resource id in the group's resources collection. */
  static newId(groupId: string): string {
    return resources(groupId).doc().id;
  }

  /** The stored displayName of a user, if any (the uploader's). */
  static async getUploaderDisplayName(
    uid: string,
  ): Promise<string | undefined> {
    const userDoc = await firestore().collection('users').doc(uid).get();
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
    const now = firestore.Timestamp.now();
    const document = {...resource, createdAt: now, updatedAt: now};
    await resources(resource.groupId).doc(resource.id).set(document);
    return document;
  }
}
