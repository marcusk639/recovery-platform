import {
  addDoc,
  collection,
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '@react-native-firebase/firestore';
import SponsorModel from './SponsorModel';
import type {
  Sponsorship,
  SponsorshipAnalytics,
  SponsorSettings,
} from '../types/sponsorship';

/** Fields of the sponsorship created when a sponsor accepts a request. */
export interface AcceptedSponsorshipFields {
  groupId: string;
  sponsorId: string;
  sponsorName: string;
  sponseeId: string;
  sponseeName: string;
}

const sponsorships = () => collection(getFirestore(), 'sponsorships');

/**
 * Sponsorship model — data access for `sponsorships` and the sponsor
 * fields on `users`. Requests live in `SponsorshipRequestModel`, chats in
 * `SponsorChatModel`. Slices must not call Firestore directly.
 *
 * Read methods delegate to SponsorModel for rules-compatible queries and
 * group analytics.
 */
export class SponsorshipModel {
  /**
   * The signed-in user's sponsorships in a group, with dates converted.
   */
  static getGroupSponsorships(groupId: string): Promise<Sponsorship[]> {
    return SponsorModel.getInstance().getGroupSponsorships(groupId);
  }

  /**
   * Group analytics from the admin-only callable.
   */
  static async getSponsorshipAnalytics(
    groupId: string,
  ): Promise<SponsorshipAnalytics> {
    return SponsorModel.getInstance().getSponsorshipAnalytics(groupId);
  }

  /** Creates an active sponsorship; returns its new id. */
  static async createSponsorship(
    groupId: string,
    sponsorId: string,
    sponseeId: string,
  ): Promise<string> {
    const docRef = await addDoc(sponsorships(), {
      groupId,
      sponsorId,
      sponseeId,
      status: 'active',
      startDate: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  }

  /** Sets the status; any status but active also stamps endDate. */
  static async updateSponsorshipStatus(
    sponsorshipId: string,
    status: 'active' | 'completed' | 'terminated',
  ): Promise<void> {
    await updateDoc(doc(sponsorships(), sponsorshipId), {
      status,
      endDate: status !== 'active' ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  }

  /** The display name on a user's document, if any. */
  static async getUserDisplayName(userId: string): Promise<string | undefined> {
    const userDoc = await getDoc(doc(getFirestore(), 'users', userId));
    return userDoc.data()?.displayName;
  }

  /**
   * Creates the active sponsorship for an accepted request; returns exactly
   * what it wrote, server-timestamp sentinels included.
   */
  static async createAcceptedSponsorship(fields: AcceptedSponsorshipFields) {
    const sponsorshipRef = doc(sponsorships());
    const sponsorship = {
      id: sponsorshipRef.id,
      groupId: fields.groupId,
      sponsorId: fields.sponsorId,
      sponsorName: fields.sponsorName,
      sponseeId: fields.sponseeId,
      sponseeName: fields.sponseeName,
      status: 'active',
      startDate: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(sponsorshipRef, sponsorship);
    return sponsorship;
  }

  /**
   * Sets `sponsorSettings.isAvailable` on the user's document, keeping the
   * other settings (defaults when there are none). Returns false, without
   * writing, when the user document has no data.
   */
  static async setSponsorAvailability(
    userId: string,
    isAvailable: boolean,
  ): Promise<boolean> {
    const userRef = doc(getFirestore(), 'users', userId);
    const userData = (await getDoc(userRef)).data();
    if (!userData) {
      return false;
    }

    const currentSettings: SponsorSettings = userData.sponsorSettings || {
      isAvailable: false,
      maxSponsees: 3,
      requirements: [],
      bio: '',
    };
    await updateDoc(userRef, {
      sponsorSettings: {...currentSettings, isAvailable},
    });
    return true;
  }
}
