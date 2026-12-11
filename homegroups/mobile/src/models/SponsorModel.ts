import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  documentId,
  getDoc,
  getDocs,
  getFirestore,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@react-native-firebase/firestore';
import {getAuth} from '@react-native-firebase/auth';
import type {
  DocumentSnapshot,
  QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';
import {
  Sponsorship,
  SponsorshipAnalytics,
  SponsorSettings,
} from '../types/sponsorship';
import {UserModel} from './UserModel';
import {Timestamp, UserDocument} from '../types/schema';
import {GroupModel} from './GroupModel';
import {FirestoreDocument} from '../types';

interface SponsorDocument {
  id: string;
  displayName: string;
  sobrietyStartDate: string;
  sponsorSettings?: {
    requirements: string[];
    bio: string;
    maxSponsees: number;
    isAvailable: boolean;
  };
}

interface SponsorshipRequestDocument {
  id: string;
  sponseeId: string;
  sponseeName: string;
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Timestamp;
}

interface SponsorshipDocument {
  groupId: string;
  sponsorId: string;
  sponseeId: string;
  sponsorName: string;
  sponseeName: string;
  status: 'active' | 'completed' | 'terminated';
  startDate: Timestamp;
  endDate?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

interface Sponsor {
  id: string;
  displayName: string;
  sobrietyDate: string;
  requirements: string[];
  bio: string;
  currentSponsees: number;
  maxSponsees: number;
}

interface SponsorshipRequest {
  id: string;
  sponseeId: string;
  sponseeName: string;
  message: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Timestamp;
}

class SponsorModel {
  private static instance: SponsorModel;

  private constructor() {}

  static getInstance(): SponsorModel {
    if (!SponsorModel.instance) {
      SponsorModel.instance = new SponsorModel();
    }
    return SponsorModel.instance;
  }

  static sponsorshipFromFirestore(
    snapshot: DocumentSnapshot<SponsorshipDocument>,
  ): Sponsorship {
    const data = snapshot.data();
    if (!data) throw new Error('Sponsorship document not found');

    return {
      id: snapshot.id,
      sponsorId: data.sponsorId,
      sponseeId: data.sponseeId,
      status: data.status,
      startDate: data.startDate.toDate(),
      endDate: data.endDate?.toDate() || null,
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
      groupId: data.groupId,
      sponsorName: data.sponsorName,
      sponseeName: data.sponseeName,
    };
  }

  static sponsorFromFirestore(
    snapshot: DocumentSnapshot<SponsorDocument>,
  ): Sponsor {
    const data = snapshot.data();
    if (!data) throw new Error('Sponsor document not found');

    return {
      id: snapshot.id,
      displayName: data.displayName,
      sobrietyDate: data.sobrietyStartDate,
      requirements: data.sponsorSettings?.requirements || [],
      bio: data.sponsorSettings?.bio || '',
      currentSponsees: 0, // This will be updated in getGroupSponsors
      maxSponsees: data.sponsorSettings?.maxSponsees || 0,
    };
  }

  static requestFromFirestore(
    snapshot: DocumentSnapshot<SponsorshipRequestDocument>,
  ): SponsorshipRequest {
    const data = snapshot.data();
    if (!data) throw new Error('Request document not found');

    return {
      id: snapshot.id,
      sponseeId: data.sponseeId,
      sponseeName: data.sponseeName,
      message: data.message,
      status: data.status,
      createdAt: data.createdAt,
    };
  }

  /**
   * The signed-in user's own sponsorships in a group, as sponsor or as
   * sponsee. The rules let a user read only sponsorships they are part of,
   * so a groupId-only query is denied. The two results are merged,
   * de-duplicated by id and sorted by id, the order a single equality query
   * returned before.
   */
  async getGroupSponsorships(groupId: string): Promise<Sponsorship[]> {
    try {
      const uid = getAuth().currentUser?.uid;
      if (!uid) throw new Error('User not authenticated');

      const ownAs = (field: 'sponsorId' | 'sponseeId') =>
        getDocs(
          query(
            collection(getFirestore(), 'sponsorships'),
            where('groupId', '==', groupId),
            where(field, '==', uid),
          ),
        );
      const snapshots = await Promise.all([
        ownAs('sponsorId'),
        ownAs('sponseeId'),
      ]);

      const byId = new Map<string, Sponsorship>();
      snapshots.forEach(snapshot =>
        snapshot.docs.forEach(snap =>
          byId.set(
            snap.id,
            SponsorModel.sponsorshipFromFirestore(
              snap as DocumentSnapshot<SponsorshipDocument>,
            ),
          ),
        ),
      );
      return [...byId.values()].sort((a, b) =>
        a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
      );
    } catch (error) {
      console.error('Error fetching group sponsorships:', error);
      throw error;
    }
  }

  async getSponsorshipAnalytics(
    groupId: string,
  ): Promise<SponsorshipAnalytics> {
    try {
      const sponsorshipsRef = query(
        collection(getFirestore(), 'sponsorships'),
        where('groupId', '==', groupId),
      );

      // Get all sponsorships
      const sponsorshipsSnapshot = await getDocs(sponsorshipsRef);
      const sponsorships = sponsorshipsSnapshot.docs.map(snap =>
        SponsorModel.sponsorshipFromFirestore(
          snap as DocumentSnapshot<SponsorshipDocument>,
        ),
      );

      // Calculate success rate
      const successfulSponsorships = sponsorships.filter(
        s => s.status === 'completed',
      ).length;
      const successRate =
        sponsorships.length > 0
          ? (successfulSponsorships / sponsorships.length) * 100
          : 0;

      // Calculate average duration for completed sponsorships only
      const completedSponsorships = sponsorships.filter(
        s => s.status === 'completed' && s.endDate,
      );
      const durations = completedSponsorships.map(s => {
        const start = s.startDate.getTime();
        const end = s.endDate!.getTime();
        return (end - start) / (1000 * 60 * 60 * 24); // Duration in days
      });
      const averageDuration =
        durations.length > 0
          ? durations.reduce((a, b) => a + b, 0) / durations.length
          : 0;

      // Get common challenges
      const challengesRef = collection(
        getFirestore(),
        'groups',
        groupId,
        'challenges',
      );
      const challengesSnapshot = await getDocs(challengesRef);
      const challenges = challengesSnapshot.docs.map(snap => snap.data());
      const challengeCounts = challenges.reduce((acc, challenge) => {
        acc[challenge.type] = (acc[challenge.type] || 0) + 1;
        return acc;
      }, {});
      const commonChallenges = Object.entries(challengeCounts)
        .map(([challenge, count]) => ({challenge, count}))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      // Get solutions
      const solutionsRef = collection(
        getFirestore(),
        'groups',
        groupId,
        'solutions',
      );
      const solutionsSnapshot = await getDocs(solutionsRef);
      const solutions = solutionsSnapshot.docs.map(snap => snap.data());
      const solutionSuccessRates = solutions.map(solution => ({
        solution: solution.description,
        successRate: solution.successRate,
      }));

      return {
        successRate,
        averageDuration,
        commonChallenges,
        solutions: solutionSuccessRates,
      };
    } catch (error) {
      console.error('Error fetching sponsorship analytics:', error);
      throw error;
    }
  }

  async createSponsorship(
    groupId: string,
    sponsorId: string,
    sponseeId: string,
  ): Promise<string> {
    try {
      const docRef = await addDoc(collection(getFirestore(), 'sponsorships'), {
        groupId,
        sponsorId,
        sponseeId,
        status: 'active',
        startDate: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return docRef.id;
    } catch (error) {
      console.error('Error creating sponsorship:', error);
      throw error;
    }
  }

  async updateSponsorshipStatus(
    groupId: string,
    sponsorshipId: string,
    status: 'active' | 'completed' | 'terminated',
  ): Promise<void> {
    try {
      await updateDoc(doc(getFirestore(), 'sponsorships', sponsorshipId), {
        status,
        endDate: status !== 'active' ? serverTimestamp() : null,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.error('Error updating sponsorship status:', error);
      throw error;
    }
  }

  async getSponsorChatMessages(
    groupId: string,
    sponsorId: string,
    sponseeId: string,
  ): Promise<any[]> {
    try {
      const chatId = [sponsorId, sponseeId].sort().join('_');
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), 'sponsorChats', chatId, 'messages'),
          orderBy('timestamp', 'asc'),
        ),
      );

      return snapshot.docs.map(message => ({
        id: message.id,
        ...message.data(),
        timestamp: message.data().timestamp.toDate(),
      }));
    } catch (error) {
      console.error('Error fetching sponsor chat messages:', error);
      throw error;
    }
  }

  async sendSponsorChatMessage(
    groupId: string,
    sponsorId: string,
    sponseeId: string,
    message: string,
    senderId: string,
  ): Promise<void> {
    try {
      const chatId = [sponsorId, sponseeId].sort().join('_');
      await addDoc(
        collection(getFirestore(), 'sponsorChats', chatId, 'messages'),
        {
          text: message,
          senderId,
          timestamp: serverTimestamp(),
          isRead: false,
        },
      );
    } catch (error) {
      console.error('Error sending sponsor chat message:', error);
      throw error;
    }
  }

  async getGroupSponsors(groupId: string): Promise<Sponsor[]> {
    try {
      const groupMembers = await GroupModel.getMembers(groupId);

      if (!groupMembers || !groupMembers.length) return [];

      // Get all potential sponsors (users with sponsorSettings.isAvailable = true)
      // Extract userId from members and batch into groups of 30 (Firestore 'in' query limit)
      const userIds = groupMembers.map(member => member.userId);
      const batches: string[][] = [];
      for (let i = 0; i < userIds.length; i += 30) {
        batches.push(userIds.slice(i, i + 30));
      }

      const sponsorsDocs: QueryDocumentSnapshot[] = [];
      for (const batch of batches) {
        const snapshot = await getDocs(
          query(
            collection(getFirestore(), 'users'),
            where('sponsorSettings.isAvailable', '==', true),
            where(documentId(), 'in', batch),
          ),
        );
        sponsorsDocs.push(...snapshot.docs);
      }

      const sponsorsSnapshot = {docs: sponsorsDocs};

      const sponsorUsers = sponsorsSnapshot.docs.map(snap =>
        UserModel.fromFirestore(
          snap as unknown as FirestoreDocument<UserDocument>,
        ),
      );

      return sponsorUsers
        .map(sponsor => {
          return {
            id: sponsor.uid,
            displayName: sponsor.displayName,
            sobrietyDate: sponsor.recoveryDate!,
            requirements: sponsor.sponsorSettings?.requirements || [],
            bio: sponsor.sponsorSettings?.bio || '',
          } as Sponsor;
        })
        .filter(
          (sponsor): sponsor is NonNullable<typeof sponsor> => sponsor !== null,
        );
    } catch (error) {
      console.error('Error fetching group sponsors:', error);
      throw error;
    }
  }

  async requestSponsorship(
    groupId: string,
    sponsorId: string,
    message: string,
  ): Promise<{groupId: string; request: SponsorshipRequest}> {
    try {
      const currentUser = await UserModel.getCurrentUser();
      if (!currentUser) throw new Error('User not authenticated');

      // Check if user already has an active sponsor or pending request
      const [activeSponsorship, pendingRequest] = await Promise.all([
        getDocs(
          query(
            collection(getFirestore(), 'sponsorships'),
            where('groupId', '==', groupId),
            where('sponseeId', '==', currentUser.uid),
            where('status', '==', 'active'),
          ),
        ),
        getDocs(
          query(
            collection(
              getFirestore(),
              'groups',
              groupId,
              'sponsorshipRequests',
            ),
            where('sponseeId', '==', currentUser.uid),
            where('status', '==', 'pending'),
          ),
        ),
      ]);

      if (!activeSponsorship.empty) {
        throw new Error('You already have an active sponsor');
      }

      if (!pendingRequest.empty) {
        throw new Error('You already have a pending sponsorship request');
      }

      // Check if the requested sponsor is available
      const sponsorDoc = await getDoc(doc(getFirestore(), 'users', sponsorId));

      const sponsorData = sponsorDoc.data();
      if (!sponsorData?.sponsorSettings?.isAvailable) {
        throw new Error('This sponsor is not currently available');
      }

      const requestRef = doc(
        collection(getFirestore(), 'groups', groupId, 'sponsorshipRequests'),
      );

      const request = {
        id: requestRef.id,
        sponseeId: currentUser.uid,
        sponseeName: currentUser.displayName,
        message,
        status: 'pending',
        createdAt: serverTimestamp(),
      };

      await setDoc(requestRef, request);

      // Get the created document to get the actual Timestamp
      const createdDoc = await getDoc(requestRef);
      return {
        groupId,
        request: SponsorModel.requestFromFirestore(
          createdDoc as DocumentSnapshot<SponsorshipRequestDocument>,
        ),
      };
    } catch (error) {
      console.error('Error requesting sponsorship:', error);
      throw error;
    }
  }

  async acceptSponsorshipRequest(groupId: string, requestId: string) {
    try {
      const currentUser = await UserModel.getCurrentUser();
      if (!currentUser) throw new Error('User not authenticated');

      const requestRef = doc(
        getFirestore(),
        'groups',
        groupId,
        'sponsorshipRequests',
        requestId,
      );

      const requestDoc = await getDoc(requestRef);
      const request = requestDoc.data();

      if (!request) throw new Error('Request not found');
      if (request.status !== 'pending')
        throw new Error('Request already processed');

      // Update request status
      await updateDoc(requestRef, {status: 'accepted'});

      // Create sponsorship
      const sponsorshipRef = doc(collection(getFirestore(), 'sponsorships'));

      const sponsorship = {
        id: sponsorshipRef.id,
        groupId,
        sponsorId: currentUser.uid,
        sponseeId: request.sponseeId,
        status: 'active',
        startDate: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(sponsorshipRef, sponsorship);
      return {groupId, requestId};
    } catch (error) {
      console.error('Error accepting sponsorship request:', error);
      throw error;
    }
  }

  async rejectSponsorshipRequest(groupId: string, requestId: string) {
    try {
      const requestRef = doc(
        getFirestore(),
        'groups',
        groupId,
        'sponsorshipRequests',
        requestId,
      );

      const requestDoc = await getDoc(requestRef);
      const request = requestDoc.data();

      if (!request) throw new Error('Request not found');
      if (request.status !== 'pending')
        throw new Error('Request already processed');

      await updateDoc(requestRef, {status: 'rejected'});
      return {groupId, requestId};
    } catch (error) {
      console.error('Error rejecting sponsorship request:', error);
      throw error;
    }
  }

  async updateSponsorAvailability(groupId: string, isAvailable: boolean) {
    try {
      const currentUser = await UserModel.getCurrentUser();
      if (!currentUser) throw new Error('User not authenticated');

      const userRef = doc(getFirestore(), 'users', currentUser.uid);
      const userDoc = await getDoc(userRef);
      const userData = userDoc.data();

      if (!userData) throw new Error('User data not found');

      const currentSettings: SponsorSettings = userData.sponsorSettings || {
        isAvailable: false,
        maxSponsees: 3,
        requirements: [],
        bio: '',
      };

      const updatedSettings: SponsorSettings = {
        ...currentSettings,
        isAvailable,
      };

      await updateDoc(userRef, {sponsorSettings: updatedSettings});
      return {groupId, isAvailable};
    } catch (error) {
      console.error('Error updating sponsor availability:', error);
      throw error;
    }
  }

  private async getActiveSponsorships(sponsorId: string) {
    try {
      const snapshot = await getDocs(
        query(
          collectionGroup(getFirestore(), 'sponsorships'),
          where('sponsorId', '==', sponsorId),
          where('status', '==', 'active'),
        ),
      );

      return snapshot.docs.map(sponsorship => ({
        id: sponsorship.id,
        ...sponsorship.data(),
      })) as Sponsorship[];
    } catch (error) {
      console.error('Error fetching active sponsorships:', error);
      throw error;
    }
  }
}

export default SponsorModel;
