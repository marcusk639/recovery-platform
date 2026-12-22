import {BusinessMeeting, AgendaItem} from '../types/domain/business-meeting';
import {
  BusinessMeetingDocument,
  AgendaItemDocument,
  COLLECTION_PATHS,
} from '../types/schema';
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
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import type {DocumentSnapshot} from '@react-native-firebase/firestore';
import {getAuth} from '@react-native-firebase/auth';
import {GroupModel} from './GroupModel';
import {logger} from '../utils/logger';

/**
 * Model for handling Business Meeting data
 */
export class BusinessMeetingModel {
  /**
   * Convert Firestore Document to BusinessMeeting app type
   */
  static fromFirestore(snapshot: DocumentSnapshot): BusinessMeeting {
    const data = snapshot.data() as BusinessMeetingDocument | undefined;
    if (!data) {
      throw new Error(`Business meeting data missing for doc ${snapshot.id}`);
    }
    return {
      id: snapshot.id,
      groupId: data.groupId,
      date: data.date.toDate(),
      startTime: data.startTime,
      endTime: data.endTime,
      location: data.location,
      isOnline: data.isOnline ?? false,
      onlineLink: data.onlineLink,
      chair: data.chair,
      secretary: data.secretary,
      attendees: data.attendees || [],
      agenda: [], // Agenda items are loaded separately from subcollection
      minutes: (data as any).minutes,
      decisions: [], // Not implementing formal decisions in standard scope
      nextMeetingDate: (data as any).nextMeetingDate?.toDate(),
      status: data.status,
      createdBy: data.createdBy,
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
    };
  }

  /**
   * Convert AgendaItem Firestore Document to app type
   */
  static agendaItemFromFirestore(snapshot: DocumentSnapshot): AgendaItem {
    const data = snapshot.data() as AgendaItemDocument | undefined;
    if (!data) {
      throw new Error(`Agenda item data missing for doc ${snapshot.id}`);
    }
    return {
      id: snapshot.id,
      title: data.title,
      description: data.description,
      presenter: data.presenter,
      type: data.type,
      timeAllotted: data.timeAllotted,
      order: data.order,
      status: data.status,
      notes: data.notes,
    };
  }

  /**
   * Convert BusinessMeeting object to Firestore document
   */
  static toFirestore(
    meeting: Partial<BusinessMeeting>,
  ): Partial<BusinessMeetingDocument> {
    const {id, agenda, decisions, ...rest} = meeting as any;
    const out: any = {...rest};

    // Convert Date to Timestamp
    if (rest.date) {
      out.date = Timestamp.fromDate(rest.date);
    }
    if (rest.nextMeetingDate) {
      out.nextMeetingDate = Timestamp.fromDate(rest.nextMeetingDate);
    }

    return out;
  }

  /**
   * Get all business meetings for a group
   */
  static async getByGroup(groupId: string): Promise<BusinessMeeting[]> {
    try {
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS),
          where('groupId', '==', groupId),
          orderBy('date', 'desc'),
        ),
      );

      if (snapshot.empty) {
        return [];
      }

      const meetings = await Promise.all(
        snapshot.docs.map(async meetingDoc => {
          const meeting = this.fromFirestore(meetingDoc);
          // Load agenda items for each meeting
          meeting.agenda = await this.getAgendaItems(meeting.id);
          return meeting;
        }),
      );

      return meetings;
    } catch (error) {
      logger.error('Error getting business meetings for group', error);
      throw error;
    }
  }

  /**
   * Get a single business meeting by ID
   */
  static async getById(meetingId: string): Promise<BusinessMeeting | null> {
    try {
      const snap = await getDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
      );

      if (!snap.exists()) {
        return null;
      }

      const meeting = this.fromFirestore(snap);
      meeting.agenda = await this.getAgendaItems(meetingId);
      return meeting;
    } catch (error) {
      logger.error('Error getting business meeting by ID', error);
      throw error;
    }
  }

  /**
   * Get agenda items for a meeting
   */
  static async getAgendaItems(meetingId: string): Promise<AgendaItem[]> {
    try {
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), COLLECTION_PATHS.AGENDA_ITEMS(meetingId)),
          orderBy('order', 'asc'),
        ),
      );

      if (snapshot.empty) {
        return [];
      }

      return snapshot.docs.map(item => this.agendaItemFromFirestore(item));
    } catch (error) {
      logger.error('Error getting agenda items', error);
      throw error;
    }
  }

  /**
   * Create a new business meeting
   */
  static async create(
    groupId: string,
    data: {
      date: Date;
      startTime: string;
      endTime?: string;
      location: string;
      isOnline: boolean;
      onlineLink?: string;
      chair: string;
      secretary: string;
      treasuryReportId?: string;
    },
  ): Promise<BusinessMeeting> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    // Permission check: Ensure user is an admin of the group
    const isAdmin = await GroupModel.isGroupAdmin(groupId, currentUser.uid);
    if (!isAdmin) {
      throw new Error(
        'User does not have permission to create business meetings.',
      );
    }

    const now = Timestamp.now();
    const docRef = doc(
      collection(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS),
    );

    const meetingData: BusinessMeetingDocument = {
      id: docRef.id,
      groupId,
      date: Timestamp.fromDate(data.date),
      startTime: data.startTime,
      endTime: data.endTime,
      location: data.location,
      isOnline: data.isOnline,
      onlineLink: data.onlineLink,
      chair: data.chair,
      secretary: data.secretary,
      attendees: [],
      treasuryReportId: data.treasuryReportId,
      status: 'scheduled',
      createdAt: now,
      updatedAt: now,
      createdBy: currentUser.uid,
    };

    try {
      await setDoc(docRef, meetingData);
      const createdDoc = await getDoc(docRef);
      return this.fromFirestore(createdDoc);
    } catch (error) {
      logger.error('Error creating business meeting', error);
      throw new Error('Failed to create business meeting.');
    }
  }

  /**
   * Update an existing business meeting
   */
  static async update(
    meetingId: string,
    updateData: Partial<BusinessMeeting>,
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      const docRef = doc(
        getFirestore(),
        COLLECTION_PATHS.BUSINESS_MEETINGS,
        meetingId,
      );

      const snap = await getDoc(docRef);
      if (!snap.exists()) {
        throw new Error('Business meeting not found');
      }

      const currentData = snap.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        currentData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error(
          'User does not have permission to update this meeting.',
        );
      }

      const now = Timestamp.now();
      const data: any = {
        ...this.toFirestore(updateData),
        updatedAt: now,
      };

      await updateDoc(docRef, data);
    } catch (error) {
      logger.error('Error updating business meeting', error);
      throw error;
    }
  }

  /**
   * Delete a business meeting
   */
  static async delete(meetingId: string): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      const docRef = doc(
        getFirestore(),
        COLLECTION_PATHS.BUSINESS_MEETINGS,
        meetingId,
      );

      const snap = await getDoc(docRef);
      if (!snap.exists()) {
        throw new Error('Business meeting not found');
      }

      const currentData = snap.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        currentData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error(
          'User does not have permission to delete this meeting.',
        );
      }

      // Delete all agenda items first
      const agendaSnapshot = await getDocs(
        collection(getFirestore(), COLLECTION_PATHS.AGENDA_ITEMS(meetingId)),
      );

      const batch = writeBatch(getFirestore());
      agendaSnapshot.docs.forEach(agendaDoc => {
        batch.delete(agendaDoc.ref);
      });
      batch.delete(docRef);

      await batch.commit();
    } catch (error) {
      logger.error('Error deleting business meeting', error);
      throw error;
    }
  }

  /**
   * Update the status of a business meeting
   */
  static async updateStatus(
    meetingId: string,
    status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled',
  ): Promise<void> {
    await this.update(meetingId, {status} as Partial<BusinessMeeting>);
  }

  /**
   * Update attendees list
   */
  static async updateAttendees(
    meetingId: string,
    attendeeIds: string[],
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      const docRef = doc(
        getFirestore(),
        COLLECTION_PATHS.BUSINESS_MEETINGS,
        meetingId,
      );

      const snap = await getDoc(docRef);
      if (!snap.exists()) {
        throw new Error('Business meeting not found');
      }

      const currentData = snap.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        currentData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error('User does not have permission to update attendees.');
      }

      await updateDoc(docRef, {
        attendees: attendeeIds,
        updatedAt: Timestamp.now(),
      });
    } catch (error) {
      logger.error('Error updating attendees', error);
      throw error;
    }
  }

  /**
   * Update meeting minutes
   */
  static async updateMinutes(
    meetingId: string,
    minutes: string,
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      const docRef = doc(
        getFirestore(),
        COLLECTION_PATHS.BUSINESS_MEETINGS,
        meetingId,
      );

      const snap = await getDoc(docRef);
      if (!snap.exists()) {
        throw new Error('Business meeting not found');
      }

      const currentData = snap.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        currentData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error('User does not have permission to update minutes.');
      }

      await updateDoc(docRef, {
        minutes,
        updatedAt: Timestamp.now(),
      });
    } catch (error) {
      logger.error('Error updating minutes', error);
      throw error;
    }
  }

  /**
   * Add an agenda item
   */
  static async addAgendaItem(
    meetingId: string,
    item: Omit<AgendaItem, 'id'>,
  ): Promise<AgendaItem> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      // Get meeting to check permissions
      const meetingDoc = await getDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
      );

      if (!meetingDoc.exists()) {
        throw new Error('Business meeting not found');
      }

      const meetingData = meetingDoc.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        meetingData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error('User does not have permission to add agenda items.');
      }

      const docRef = doc(
        collection(getFirestore(), COLLECTION_PATHS.AGENDA_ITEMS(meetingId)),
      );

      const agendaData: AgendaItemDocument = {
        id: docRef.id,
        title: item.title,
        description: item.description,
        presenter: item.presenter,
        type: item.type,
        timeAllotted: item.timeAllotted,
        order: item.order,
        status: item.status || 'pending',
        notes: item.notes,
      };

      await setDoc(docRef, agendaData);

      // Update meeting's updatedAt
      await updateDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
        {updatedAt: Timestamp.now()},
      );

      return {
        ...item,
        id: docRef.id,
        status: item.status || 'pending',
      };
    } catch (error) {
      logger.error('Error adding agenda item', error);
      throw error;
    }
  }

  /**
   * Update an agenda item
   */
  static async updateAgendaItem(
    meetingId: string,
    itemId: string,
    updateData: Partial<AgendaItem>,
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      // Get meeting to check permissions
      const meetingDoc = await getDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
      );

      if (!meetingDoc.exists()) {
        throw new Error('Business meeting not found');
      }

      const meetingData = meetingDoc.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        meetingData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error(
          'User does not have permission to update agenda items.',
        );
      }

      const {id, ...data} = updateData;

      await updateDoc(
        doc(getFirestore(), COLLECTION_PATHS.AGENDA_ITEMS(meetingId), itemId),
        data,
      );

      // Update meeting's updatedAt
      await updateDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
        {updatedAt: Timestamp.now()},
      );
    } catch (error) {
      logger.error('Error updating agenda item', error);
      throw error;
    }
  }

  /**
   * Remove an agenda item
   */
  static async removeAgendaItem(
    meetingId: string,
    itemId: string,
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      // Get meeting to check permissions
      const meetingDoc = await getDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
      );

      if (!meetingDoc.exists()) {
        throw new Error('Business meeting not found');
      }

      const meetingData = meetingDoc.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        meetingData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error(
          'User does not have permission to remove agenda items.',
        );
      }

      await deleteDoc(
        doc(getFirestore(), COLLECTION_PATHS.AGENDA_ITEMS(meetingId), itemId),
      );

      // Update meeting's updatedAt
      await updateDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
        {updatedAt: Timestamp.now()},
      );
    } catch (error) {
      logger.error('Error removing agenda item', error);
      throw error;
    }
  }

  /**
   * Reorder agenda items
   */
  static async reorderAgendaItems(
    meetingId: string,
    itemOrders: {id: string; order: number}[],
  ): Promise<void> {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      throw new Error('Authentication required.');
    }

    try {
      // Get meeting to check permissions
      const meetingDoc = await getDoc(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
      );

      if (!meetingDoc.exists()) {
        throw new Error('Business meeting not found');
      }

      const meetingData = meetingDoc.data() as BusinessMeetingDocument;

      // Permission check
      const isAdmin = await GroupModel.isGroupAdmin(
        meetingData.groupId,
        currentUser.uid,
      );
      if (!isAdmin) {
        throw new Error(
          'User does not have permission to reorder agenda items.',
        );
      }

      const batch = writeBatch(getFirestore());

      for (const item of itemOrders) {
        const itemRef = doc(
          getFirestore(),
          COLLECTION_PATHS.AGENDA_ITEMS(meetingId),
          item.id,
        );
        batch.update(itemRef, {order: item.order});
      }

      // Update meeting's updatedAt
      batch.update(
        doc(getFirestore(), COLLECTION_PATHS.BUSINESS_MEETINGS, meetingId),
        {updatedAt: Timestamp.now()},
      );

      await batch.commit();
    } catch (error) {
      logger.error('Error reordering agenda items', error);
      throw error;
    }
  }
}
