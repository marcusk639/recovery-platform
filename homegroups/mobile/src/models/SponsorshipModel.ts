import firestore from '@react-native-firebase/firestore';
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

const sponsorships = () => firestore().collection('sponsorships');

/**
 * Sponsorship model — Firestore data access for `sponsorships`, the group
 * analytics subcollections (`challenges`, `solutions`) and the sponsor
 * fields on `users`. Requests live in `SponsorshipRequestModel`, chats in
 * `SponsorChatModel`. Slices must not call Firestore directly.
 *
 * Errors propagate unchanged and are not logged here, as before the slice's
 * Firestore calls moved into this model.
 *
 * The older instance-based `SponsorModel` is unused and has drifted from
 * the slice's behavior; nothing here delegates to it.
 */
export class SponsorshipModel {
  /**
   * Every sponsorship in a group, as raw `{id, ...data}`. Date fields are
   * NOT converted: they hold whatever Firestore returned.
   */
  static getGroupSponsorships(groupId: string): Promise<Sponsorship[]> {
    return SponsorshipModel.querySponsorships(groupId);
  }

  /**
   * Success rate, mean completed duration in days, the five most common
   * challenges and the solutions recorded for a group.
   */
  static async getSponsorshipAnalytics(
    groupId: string,
  ): Promise<SponsorshipAnalytics> {
    const all = await SponsorshipModel.querySponsorships(groupId);

    const successfulSponsorships = all.filter(
      s => s.status === 'completed',
    ).length;
    const successRate =
      all.length > 0 ? (successfulSponsorships / all.length) * 100 : 0;

    const completedSponsorships = all.filter(
      s => s.status === 'completed' && s.endDate,
    );
    const durations = completedSponsorships.map(s => {
      const start = s.startDate.getTime();
      const end = s.endDate!.getTime();
      return (end - start) / (1000 * 60 * 60 * 24);
    });
    const averageDuration =
      durations.length > 0
        ? durations.reduce((a, b) => a + b, 0) / durations.length
        : 0;

    const challengesSnapshot = await firestore()
      .collection('groups')
      .doc(groupId)
      .collection('challenges')
      .get();
    const challenges = challengesSnapshot.docs.map(doc => doc.data());
    const challengeCounts = challenges.reduce((acc, challenge) => {
      acc[challenge.type] = (acc[challenge.type] || 0) + 1;
      return acc;
    }, {});
    const commonChallenges = Object.entries(challengeCounts)
      .map(([challenge, count]) => ({challenge, count}))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const solutionsSnapshot = await firestore()
      .collection('groups')
      .doc(groupId)
      .collection('solutions')
      .get();
    const solutions = solutionsSnapshot.docs.map(doc => doc.data());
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
  }

  /** Creates an active sponsorship; returns its new id. */
  static async createSponsorship(
    groupId: string,
    sponsorId: string,
    sponseeId: string,
  ): Promise<string> {
    const docRef = await sponsorships().add({
      groupId,
      sponsorId,
      sponseeId,
      status: 'active',
      startDate: firestore.FieldValue.serverTimestamp(),
      createdAt: firestore.FieldValue.serverTimestamp(),
      updatedAt: firestore.FieldValue.serverTimestamp(),
    });
    return docRef.id;
  }

  /** Sets the status; any status but active also stamps endDate. */
  static async updateSponsorshipStatus(
    sponsorshipId: string,
    status: 'active' | 'completed' | 'terminated',
  ): Promise<void> {
    await sponsorships()
      .doc(sponsorshipId)
      .update({
        status,
        endDate:
          status !== 'active' ? firestore.FieldValue.serverTimestamp() : null,
        updatedAt: firestore.FieldValue.serverTimestamp(),
      });
  }

  /** The display name on a user's document, if any. */
  static async getUserDisplayName(userId: string): Promise<string | undefined> {
    const userDoc = await firestore().collection('users').doc(userId).get();
    return userDoc.data()?.displayName;
  }

  /**
   * Creates the active sponsorship for an accepted request; returns exactly
   * what it wrote, server-timestamp sentinels included.
   */
  static async createAcceptedSponsorship(fields: AcceptedSponsorshipFields) {
    const sponsorshipRef = sponsorships().doc();
    const sponsorship = {
      id: sponsorshipRef.id,
      groupId: fields.groupId,
      sponsorId: fields.sponsorId,
      sponsorName: fields.sponsorName,
      sponseeId: fields.sponseeId,
      sponseeName: fields.sponseeName,
      status: 'active',
      startDate: firestore.FieldValue.serverTimestamp(),
      createdAt: firestore.FieldValue.serverTimestamp(),
      updatedAt: firestore.FieldValue.serverTimestamp(),
    };
    await sponsorshipRef.set(sponsorship);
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
    const userRef = firestore().collection('users').doc(userId);
    const userData = (await userRef.get()).data();
    if (!userData) {
      return false;
    }

    const currentSettings: SponsorSettings = userData.sponsorSettings || {
      isAvailable: false,
      maxSponsees: 3,
      requirements: [],
      bio: '',
    };
    await userRef.update({
      sponsorSettings: {...currentSettings, isAvailable},
    });
    return true;
  }

  private static async querySponsorships(groupId: string) {
    const snapshot = await sponsorships().where('groupId', '==', groupId).get();
    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    })) as Sponsorship[];
  }
}
