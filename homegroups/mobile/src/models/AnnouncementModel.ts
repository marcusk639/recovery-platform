import {Announcement} from '../types';
import {
  FirestoreDocument,
  AnnouncementDocument,
  COLLECTION_PATHS,
  Timestamp,
} from '../types/schema';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  increment,
  limit as queryLimit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  Timestamp as FirestoreTimestamp,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';
import type {DocumentSnapshot} from '@react-native-firebase/firestore';
import {getAuth} from '@react-native-firebase/auth';
import {GroupModel} from './GroupModel'; // For permission checks
import {logger} from '../utils/logger';

/**
 * Model for handling Announcement data
 */
export class AnnouncementModel {
  /**
   * Convert Firestore Document to Announcement app type
   */
  static fromFirestore(snapshot: DocumentSnapshot): Announcement {
    const data = snapshot.data() as AnnouncementDocument | undefined; // Get data
    if (!data) {
      throw new Error(`Announcement data missing for doc ${snapshot.id}`);
    }
    return {
      id: snapshot.id, // Use snapshot ID
      groupId: data.groupId,
      title: data.title,
      content: data.content,
      isPinned: data.isPinned ?? false,
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
      createdBy: data.createdBy,
      authorName: data.authorName,
      expiresAt: data.expiresAt?.toDate(),
      userId: data.userId,
      memberId: data.memberId,
      readBy: data.readBy ?? [],
      readCount: data.readCount ?? 0,
      status: data.status ?? 'published',
      scheduledFor: data.scheduledFor?.toDate(),
      publishedAt: data.publishedAt?.toDate(),
    };
  }

  /**
   * Convert Announcement object to Firestore document
   */
  static toFirestore(
    announcement: Partial<Announcement>,
  ): Partial<AnnouncementDocument> {
    const {id, ...rest} = announcement as any;
    return rest;
  }

  /**
   * @deprecated Use `getAnnouncementsForGroup` instead, which supports status
   * filtering and pagination. This method remains for internal use by
   * `fetchAnnouncementById`.
   */
  static async getByGroup(groupId: string): Promise<Announcement[]> {
    try {
      // Query the top-level announcements collection filtering by groupId
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS),
          where('groupId', '==', groupId),
          orderBy('createdAt', 'desc'),
        ),
      );

      if (snapshot.empty) {
        return [];
      }

      const announcements = snapshot.docs.map(announcementDoc =>
        this.fromFirestore(announcementDoc),
      );
      return announcements;
    } catch (error) {
      logger.error('Error getting announcements for group', error);
      throw error;
    }
  }

  /**
   * Create a new announcement
   */
  static async create(
    announcement: Partial<Announcement>,
  ): Promise<Announcement> {
    try {
      const now = FirestoreTimestamp.now();
      const data = {
        ...this.toFirestore(announcement),
        createdAt: now,
        updatedAt: now,
      };

      // Add announcement to top-level collection
      const docRef = await addDoc(
        collection(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS),
        data,
      );

      // If the announcement is pinned, manage the pinned announcements
      if (announcement.isPinned) {
        await this.managePinnedAnnouncements(announcement.groupId!, docRef.id);
      }

      return {
        id: docRef.id,
        ...announcement,
        createdAt: now.toDate(),
        updatedAt: now.toDate(),
      } as Announcement;
    } catch (error) {
      logger.error('Error creating announcement', error);
      throw error;
    }
  }

  /**
   * Update an existing announcement
   */
  static async update(
    id: string,
    updateData: Partial<Announcement>,
  ): Promise<void> {
    try {
      const now = FirestoreTimestamp.now();
      const data = {
        ...this.toFirestore(updateData),
        updatedAt: now,
      };

      // Get the current document to check if isPinned status is changing
      const docRef = doc(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS, id);
      const snapshot = await getDoc(docRef);

      if (!snapshot.exists()) {
        throw new Error('Announcement not found');
      }

      const currentData = snapshot.data() as AnnouncementDocument;

      // If pinned status is changing to true, manage pinned announcements
      if (updateData.isPinned === true && !currentData.isPinned) {
        await this.managePinnedAnnouncements(currentData.groupId, id);
      }

      await updateDoc(docRef, data);
    } catch (error) {
      logger.error('Error updating announcement', error);
      throw error;
    }
  }

  /**
   * Delete an announcement
   */
  static async delete(id: string): Promise<void> {
    try {
      await deleteDoc(doc(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS, id));
    } catch (error) {
      logger.error('Error deleting announcement', error);
      throw error;
    }
  }

  /**
   * Private method to manage pinned announcements (only 3 are allowed per group)
   */
  private static async managePinnedAnnouncements(
    groupId: string,
    newPinnedId: string,
  ): Promise<void> {
    try {
      // Get current pinned announcements
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS),
          where('groupId', '==', groupId),
          where('isPinned', '==', true),
          orderBy('createdAt', 'asc'),
        ),
      );

      // If there are already 3 pinned announcements, unpin the oldest one
      if (snapshot.size >= 3) {
        // Skip the one we just pinned
        const announcements = snapshot.docs
          .map(pinnedDoc => ({
            id: pinnedDoc.id,
            ...(pinnedDoc.data() as AnnouncementDocument),
          }))
          .filter(pinned => pinned.id !== newPinnedId);

        if (announcements.length >= 3) {
          // Unpin the oldest one (first in the list since we ordered by createdAt asc)
          await updateDoc(
            doc(
              getFirestore(),
              COLLECTION_PATHS.ANNOUNCEMENTS,
              announcements[0].id,
            ),
            {isPinned: false},
          );
        }
      }
    } catch (error) {
      logger.error('Error managing pinned announcements', error);
      throw error;
    }
  }

  /**
   * Fetch announcements for a specific group, ordered by creation date.
   *
   * @param groupId - The group to fetch announcements for
   * @param includeScheduled - When false (default), scheduled announcements are
   *   excluded. Admins should pass true to see all announcements.
   * @param limit - Maximum number of documents to fetch from Firestore before
   *   client-side filtering
   *
   * Backward-compatibility note: documents that predate the `status` field have
   * no `status` value.  `fromFirestore` maps those as `'published'`, so the
   * client-side filter `a.status !== 'scheduled'` correctly includes them.
   */
  static async getAnnouncementsForGroup(
    groupId: string,
    includeScheduled = false,
    limit = 20,
  ): Promise<Announcement[]> {
    try {
      // Firestore does not support "field != value" combined with orderBy on a
      // different field without a composite index, so we fetch and filter
      // client-side for the non-admin path.
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS),
          where('groupId', '==', groupId),
          orderBy('createdAt', 'desc'),
          queryLimit(limit),
        ),
      );

      const announcements = snapshot.docs.map(announcementDoc =>
        this.fromFirestore(announcementDoc),
      );

      if (!includeScheduled) {
        // Exclude scheduled announcements; treat undefined status as 'published'
        return announcements.filter(
          (a: Announcement) => a.status !== 'scheduled',
        );
      }

      return announcements;
    } catch (error) {
      logger.error('Error fetching announcements for group', error);
      throw new Error('Failed to fetch announcements.');
    }
  }

  /**
   * Create a new announcement for a group
   */
  static async createAnnouncement(
    groupId: string,
    data: {
      title: string;
      content: string;
      isPinned?: boolean;
      expiresAt?: Date | null;
      userId: string;
      memberId: string;
      scheduledFor?: Date;
    },
  ): Promise<Announcement> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    // Permission check: Ensure user is an admin of the group
    const isAdmin = await GroupModel.isGroupAdmin(groupId, currentUser.uid);
    if (!isAdmin) {
      throw new Error('User does not have permission to create announcements.');
    }

    const now = new Date();
    const isScheduled = !!data.scheduledFor && data.scheduledFor > now;
    const newDocRef = doc(
      collection(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS),
    );

    const announcementData: AnnouncementDocument = {
      groupId: groupId,
      userId: data.userId,
      memberId: data.memberId,
      title: data.title,
      content: data.content,
      isPinned: data.isPinned ?? false,
      createdAt: FirestoreTimestamp.fromDate(now),
      updatedAt: FirestoreTimestamp.fromDate(now),
      createdBy: currentUser.uid,
      authorName: currentUser.displayName || 'Admin', // Use display name
      ...(data.expiresAt && {
        expiresAt: FirestoreTimestamp.fromDate(data.expiresAt),
      }),
      status: isScheduled ? 'scheduled' : 'published',
      ...(data.scheduledFor && {
        scheduledFor: FirestoreTimestamp.fromDate(data.scheduledFor),
      }),
      ...(!isScheduled && {
        publishedAt: FirestoreTimestamp.now(),
      }),
    };

    try {
      await setDoc(newDocRef, announcementData);
      // Construct the returned Announcement from known data (avoids extra read)
      return {
        id: newDocRef.id,
        groupId,
        title: announcementData.title,
        content: announcementData.content,
        isPinned: announcementData.isPinned,
        createdAt: now,
        updatedAt: now,
        createdBy: currentUser.uid,
        authorName: announcementData.authorName,
        expiresAt: data.expiresAt ?? undefined,
        userId: data.userId,
        memberId: data.memberId,
        readBy: [],
        readCount: 0,
        status: isScheduled ? 'scheduled' : 'published',
        scheduledFor: data.scheduledFor ?? undefined,
        publishedAt: isScheduled ? undefined : now,
      };
    } catch (error) {
      logger.error('Error creating announcement', error);
      throw new Error('Failed to create announcement.');
    }
  }

  /**
   * Mark an announcement as read by a user.
   * Uses a transaction so readCount is only incremented if the user has not
   * already read the announcement — preventing double-counting even if the
   * caller is invoked more than once.
   */
  static async markAsRead(
    announcementId: string,
    userId: string,
  ): Promise<void> {
    const ref = doc(
      getFirestore(),
      COLLECTION_PATHS.ANNOUNCEMENTS,
      announcementId,
    );
    await runTransaction(getFirestore(), async transaction => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) {
        return;
      }
      const existing = (snapshot.data() as AnnouncementDocument).readBy ?? [];
      if (existing.includes(userId)) {
        // Already marked as read — update readBy idempotently but skip count
        transaction.update(ref, {
          readBy: arrayUnion(userId),
        });
      } else {
        transaction.update(ref, {
          readBy: arrayUnion(userId),
          readCount: increment(1),
        });
      }
    });
  }

  /**
   * Delete an announcement
   */
  static async deleteAnnouncement(
    groupId: string,
    announcementId: string,
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    // Permission check
    const isAdmin = await GroupModel.isGroupAdmin(groupId, currentUser.uid);
    // Optional: Allow creator to delete?
    // const announcementDoc = await getDoc(doc(getFirestore(), COLLECTION_PATHS.ANNOUNCEMENTS, announcementId));
    // const isCreator = announcementDoc.data()?.createdBy === currentUser.uid;
    // if (!isAdmin && !isCreator) { ... }
    if (!isAdmin) {
      throw new Error(
        'User does not have permission to delete this announcement.',
      );
    }

    try {
      const docRef = doc(
        getFirestore(),
        COLLECTION_PATHS.ANNOUNCEMENTS,
        announcementId,
      );
      await deleteDoc(docRef);
    } catch (error) {
      logger.error('Error deleting announcement', error);
      throw new Error('Failed to delete announcement.');
    }
  }
}
