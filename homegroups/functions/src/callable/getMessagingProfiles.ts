import {
  onCall,
  CallableRequest,
  HttpsError,
} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import { db } from "../utils/firebase";
import { requireAuth, validateData } from "../utils/callableWrapper";

const MAX_USERS = 50;

const getMessagingProfilesSchema = z.object({
  userIds: z.array(z.string().trim().min(1).max(128)).min(1).max(MAX_USERS),
});

export interface MessagingProfile {
  userId: string;
  displayName: string | null;
  photoUrl: string | null;
  acceptsDirectMessages: boolean;
}

/** The groups a user belongs to, from the members docs (server-written). */
async function groupIdsOf(userId: string): Promise<Set<string>> {
  const snapshot = await db
    .collection("members")
    .where("userId", "==", userId)
    .get();
  return new Set(
    snapshot.docs
      .map((doc) => doc.data().groupId)
      .filter((groupId): groupId is string => typeof groupId === "string"),
  );
}

async function profileIfShared(
  userId: string,
  callerGroups: Set<string>,
): Promise<MessagingProfile | null> {
  const theirGroups = await groupIdsOf(userId);
  if (![...theirGroups].some((groupId) => callerGroups.has(groupId))) {
    return null;
  }
  const user = await db.collection("users").doc(userId).get();
  if (!user.exists) return null;
  const data = user.data() ?? {};
  return {
    userId,
    displayName: typeof data.displayName === "string" ? data.displayName : null,
    photoUrl: typeof data.photoUrl === "string" ? data.photoUrl : null,
    acceptsDirectMessages: data.privacySettings?.allowDirectMessages !== false,
  };
}

/**
 * getMessagingProfiles — what direct messages need to know about other
 * members: name, photo and whether they accept DMs (Member Details -> Message
 * and the Messages inbox). users/{uid} stays readable only by its owner, so
 * fields people hide (phone, email, sobriety date, other groups) never leave
 * the server. Only people who share a group with the caller, by the members
 * docs, are returned; anyone else is left out.
 */
export const getMessagingProfiles = onCall(
  async (
    request: CallableRequest<unknown>,
  ): Promise<{ profiles: MessagingProfile[] }> => {
    const uid = requireAuth(request);
    const { userIds } = validateData(getMessagingProfilesSchema, request.data);

    try {
      const targets = [...new Set(userIds)].filter((id) => id !== uid);
      const callerGroups = await groupIdsOf(uid);
      if (callerGroups.size === 0 || targets.length === 0) {
        return { profiles: [] };
      }

      const profiles = await Promise.all(
        targets.map((id) => profileIfShared(id, callerGroups)),
      );
      return {
        profiles: profiles.filter((p): p is MessagingProfile => p !== null),
      };
    } catch (err) {
      logger.error("getMessagingProfiles failed", err);
      throw new HttpsError("internal", "Unable to load profiles.");
    }
  },
);
