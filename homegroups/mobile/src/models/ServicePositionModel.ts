import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  setDoc,
  Timestamp,
  updateDoc,
} from '@react-native-firebase/firestore';
import type {DocumentSnapshot} from '@react-native-firebase/firestore';
import {getAuth} from '@react-native-firebase/auth';
import {ServicePosition} from '../types';
import {ServicePositionDocument, COLLECTION_PATHS} from '../types/schema';
import {GroupModel} from './GroupModel'; // For permission checks

export class ServicePositionModel {
  /**
   * Convert Firestore doc to ServicePosition app type
   */
  static fromFirestore(snapshot: DocumentSnapshot): ServicePosition {
    const data = snapshot.data() as ServicePositionDocument | undefined;
    if (!data)
      throw new Error(`Service position data missing for doc ${snapshot.id}`);
    return {
      id: snapshot.id,
      groupId: data.groupId,
      name: data.name,
      description: data.description,
      commitmentLength: data.commitmentLength ?? undefined,
      currentHolderId: data.currentHolderId ?? null,
      currentHolderName: data.currentHolderName ?? null,
      termStartDate: data.termStartDate?.toDate() ?? null,
      termEndDate: data.termEndDate?.toDate() ?? null,
      remindersSent: data.remindersSent,
      createdAt: data.createdAt.toDate(), // Should always exist
      updatedAt: data.updatedAt.toDate(), // Should always exist
    };
  }

  /**
   * Get all service positions for a group
   */
  static async getPositionsForGroup(
    groupId: string,
  ): Promise<ServicePosition[]> {
    try {
      const snapshot = await getDocs(
        query(
          collection(
            getFirestore(),
            COLLECTION_PATHS.SERVICE_POSITIONS(groupId),
          ),
          orderBy('name', 'asc'), // Order alphabetically by name
        ),
      );

      if (!snapshot) {
        console.warn(`No snapshot returned for group ${groupId}`);
        return [];
      }

      return snapshot.docs.map(positionDoc => this.fromFirestore(positionDoc));
    } catch (error) {
      console.error(
        `Error getting service positions for group ${groupId}:`,
        error,
      );
      // Return empty array instead of throwing to prevent loading state from hanging
      return [];
    }
  }

  /**
   * Create a new service position (Admin only)
   */
  static async createPosition(
    groupId: string,
    data: {
      name: string;
      description?: string;
      commitmentLength?: number;
      termStartDate?: Date;
      termEndDate?: Date;
    },
  ): Promise<ServicePosition> {
    const currentUser = getAuth().currentUser;
    if (
      !currentUser ||
      !(await GroupModel.isGroupAdmin(groupId, currentUser.uid))
    ) {
      throw new Error('Permission denied: Only admins can create positions.');
    }

    const now = new Date();
    const positionRef = doc(
      collection(getFirestore(), COLLECTION_PATHS.SERVICE_POSITIONS(groupId)),
    );

    const positionData: Omit<ServicePositionDocument, 'id'> = {
      groupId,
      name: data.name,
      description: data.description ?? '',
      commitmentLength: data.commitmentLength ?? null,
      currentHolderId: null,
      currentHolderName: null,
      termStartDate: data.termStartDate
        ? Timestamp.fromDate(data.termStartDate)
        : null,
      termEndDate: data.termEndDate
        ? Timestamp.fromDate(data.termEndDate)
        : null,
      createdAt: Timestamp.fromDate(now),
      updatedAt: Timestamp.fromDate(now),
    };

    try {
      await setDoc(positionRef, positionData);
      const createdDoc = await getDoc(positionRef);
      return this.fromFirestore(createdDoc);
    } catch (error) {
      console.error(`Error creating position in group ${groupId}:`, error);
      throw new Error('Failed to create service position.');
    }
  }

  /**
   * Update a service position (e.g., assign holder, dates) (Admin only)
   */
  static async updatePosition(
    groupId: string,
    positionId: string,
    updateData: Partial<Omit<ServicePosition, 'id' | 'groupId' | 'createdAt'>>,
  ): Promise<ServicePosition> {
    const currentUser = getAuth().currentUser;
    if (
      !currentUser ||
      !(await GroupModel.isGroupAdmin(groupId, currentUser.uid))
    ) {
      throw new Error('Permission denied: Only admins can update positions.');
    }

    const positionRef = doc(
      collection(getFirestore(), COLLECTION_PATHS.SERVICE_POSITIONS(groupId)),
      positionId,
    );

    // Prepare Firestore update data
    const firestoreUpdate: Partial<ServicePositionDocument> = {
      updatedAt: Timestamp.now(),
    };
    if (updateData.name !== undefined) firestoreUpdate.name = updateData.name;
    if (updateData.description !== undefined)
      firestoreUpdate.description = updateData.description;
    if (updateData.commitmentLength !== undefined)
      firestoreUpdate.commitmentLength = updateData.commitmentLength ?? null;
    if (updateData.currentHolderId !== undefined)
      firestoreUpdate.currentHolderId = updateData.currentHolderId; // Can be null to unassign
    if (updateData.currentHolderName !== undefined)
      firestoreUpdate.currentHolderName = updateData.currentHolderName; // Can be null
    if (updateData.termStartDate !== undefined)
      firestoreUpdate.termStartDate = updateData.termStartDate
        ? Timestamp.fromDate(updateData.termStartDate)
        : null;
    if (updateData.termEndDate !== undefined)
      firestoreUpdate.termEndDate = updateData.termEndDate
        ? Timestamp.fromDate(updateData.termEndDate)
        : null;

    try {
      await updateDoc(positionRef, firestoreUpdate);
      const updatedDoc = await getDoc(positionRef);
      return this.fromFirestore(updatedDoc);
    } catch (error) {
      console.error(
        `Error updating position ${positionId} in group ${groupId}:`,
        error,
      );
      throw new Error('Failed to update service position.');
    }
  }

  /**
   * Delete a service position (Admin only)
   */
  static async deletePosition(
    groupId: string,
    positionId: string,
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (
      !currentUser ||
      !(await GroupModel.isGroupAdmin(groupId, currentUser.uid))
    ) {
      throw new Error('Permission denied: Only admins can delete positions.');
    }

    try {
      const positionRef = doc(
        collection(getFirestore(), COLLECTION_PATHS.SERVICE_POSITIONS(groupId)),
        positionId,
      );
      await deleteDoc(positionRef);
    } catch (error) {
      console.error(
        `Error deleting position ${positionId} in group ${groupId}:`,
        error,
      );
      throw new Error('Failed to delete service position.');
    }
  }
}
