import {
  collection,
  getDocs,
  getFirestore,
  orderBy,
  query,
  where,
} from '@react-native-firebase/firestore';
import type {
  AdminRemovalRequest,
  AdminRemovalVote,
} from '../types/domain/admin-removal';
import {COLLECTION_PATHS} from '../types/schema';
import type {
  AdminRemovalRequestDocument,
  AdminRemovalVoteDocument,
} from '../types/schema';

/**
 * Maps request data to the domain type, timestamps as ISO strings. A
 * missing createdAt or expiresAt throws.
 */
function toRequest(doc: any, id: string): AdminRemovalRequest {
  const d = doc as AdminRemovalRequestDocument;
  return {
    id,
    groupId: d.groupId,
    targetAdminId: d.targetAdminId,
    targetAdminName: d.targetAdminName,
    initiatedBy: d.initiatedBy,
    initiatedByName: d.initiatedByName,
    reason: d.reason,
    status: d.status,
    createdAt: d.createdAt.toDate().toISOString(),
    expiresAt: d.expiresAt.toDate().toISOString(),
    resolvedAt: d.resolvedAt?.toDate().toISOString(),
    votesFor: d.votesFor,
    votesAgainst: d.votesAgainst,
    votesAbstain: d.votesAbstain,
    totalEligibleVoters: d.totalEligibleVoters,
    adminResponse: d.adminResponse,
    adminRespondedAt: d.adminRespondedAt?.toDate().toISOString(),
  };
}

/**
 * Admin removal model — Firestore reads of `admin_removal_requests` and
 * their `votes` subcollection. Writes go through callables, which the
 * slice calls. Slices must not call Firestore directly. Errors propagate
 * unchanged.
 */
export class AdminRemovalModel {
  /** A group's removal requests, newest first. */
  static async getRequestsForGroup(
    groupId: string,
  ): Promise<AdminRemovalRequest[]> {
    const snapshot = await getDocs(
      query(
        collection(getFirestore(), COLLECTION_PATHS.ADMIN_REMOVAL_REQUESTS),
        where('groupId', '==', groupId),
        orderBy('createdAt', 'desc'),
      ),
    );
    return snapshot.docs.map(doc => toRequest(doc.data(), doc.id));
  }

  /** Every vote on a request, unordered, votedAt as an ISO string. */
  static async getVotes(requestId: string): Promise<AdminRemovalVote[]> {
    const snapshot = await getDocs(
      collection(
        getFirestore(),
        COLLECTION_PATHS.ADMIN_REMOVAL_VOTES(requestId),
      ),
    );
    return snapshot.docs.map(doc => {
      const d = doc.data() as AdminRemovalVoteDocument;
      return {
        userId: d.userId,
        userName: d.userName,
        vote: d.vote,
        votedAt: d.votedAt.toDate().toISOString(),
      };
    });
  }
}
