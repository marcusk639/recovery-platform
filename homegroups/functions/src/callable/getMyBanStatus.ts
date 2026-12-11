import { onCall, CallableRequest } from "firebase-functions/v2/https";
import { z } from "zod";
import { db } from "../utils/firebase";
import { requireAuth, validateData } from "../utils/callableWrapper";

interface GetMyBanStatusInput {
  groupId: string;
}

export interface GetMyBanStatusOutput {
  isBanned: boolean;
  /** ISO time the ban ends; null when not banned or when the ban is permanent. */
  expiresAt: string | null;
}

const getMyBanStatusSchema = z.object({
  groupId: z.string().trim().min(1),
});

type ExpiryValue = { toDate: () => Date } | Date | string | number;

function toDate(value: ExpiryValue): Date {
  if (typeof value === "object" && "toDate" in value) return value.toDate();
  return new Date(value as Date | string | number);
}

/**
 * getMyBanStatus — tells the caller whether they are banned from a group.
 *
 * Banned means an active ban (isActive == true) that is platform-wide
 * (groupId == null) or for this group, and has not expired (no expiresAt =
 * permanent). This is the check the mobile ReportModel.isUserBanned ran
 * against user_bans directly; it runs here with the Admin SDK so user_bans
 * stays closed to clients and the caller never sees the ban's reason or who
 * issued it. Only the caller's own status is returned.
 */
export const getMyBanStatus = onCall(
  async (
    request: CallableRequest<GetMyBanStatusInput>,
  ): Promise<GetMyBanStatusOutput> => {
    const uid = requireAuth(request);
    const { groupId } = validateData(getMyBanStatusSchema, request.data);

    const snapshot = await db
      .collection("user_bans")
      .where("userId", "==", uid)
      .where("isActive", "==", true)
      .get();

    const now = Date.now();
    let isBanned = false;
    let permanent = false;
    let latestExpiry: Date | null = null;

    for (const doc of snapshot.docs) {
      const ban = doc.data();
      if (ban.isActive !== true) continue;
      const banGroup = ban.groupId ?? null;
      if (banGroup !== null && banGroup !== groupId) continue;

      if (ban.expiresAt === undefined || ban.expiresAt === null) {
        isBanned = true;
        permanent = true;
        continue;
      }
      const expiry = toDate(ban.expiresAt);
      if (expiry.getTime() <= now) continue;
      isBanned = true;
      if (!latestExpiry || expiry > latestExpiry) latestExpiry = expiry;
    }

    return {
      isBanned,
      expiresAt:
        isBanned && !permanent && latestExpiry
          ? latestExpiry.toISOString()
          : null,
    };
  },
);
