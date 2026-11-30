import {
  userCollection,
  app,
  addNotification,
  getUser,
} from "../api/firestore";
import { User } from "../entities/User";
import admin from "firebase-admin";
import { InviteEmailPayload } from "../entities/Email";
import { Notification } from "../entities/Notification";
import { getTodaysDate } from "./date";
import { logger } from "firebase-functions";
import { BatchResponse } from "firebase-admin/lib/messaging/messaging-api";
import { houseStaffRecipients } from "./staffRecipients";
import { sendFailure } from "./fcmLog";
import { DEFAULT_CHANNEL_ID, deliverToStaff, type HouseDelivery } from "./staffDelivery";
import { pushData, type PushScreen, type PushTarget } from "./pushTarget";

interface SendNotificationParams {
  recipientId: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  target?: PushTarget;
}

export async function sendNotification(
  params: SendNotificationParams
): Promise<void> {
  const { recipientId, title, body, data, target } = params;
  const tap = target ? pushData(target) : {};
  try {
    const user = await getUser(recipientId);

    if (user === undefined || user === null) {
      throw new Error("User is undefined.");
    }

    // The notification block is what the OS shows with the app in the
    // background (the app's background handler is a no-op, and iOS doesn't
    // deliver data-only pushes to a backgrounded app). The notifee data is what
    // the app shows itself in the Android foreground, where FCM shows nothing.
    // The tap target goes in both: the top-level data is what a tap on the
    // OS-shown notification hands the app, the notifee data what a tap on the
    // app-shown one does.
    // The channel is `default-channel-id`: the one the app creates at startup
    // (`regroup/mobile/src/services/notifications/service.ts`). An id the app
    // never created falls back to Android's "Miscellaneous" channel.
    const result = await admin.messaging(app).sendEachForMulticast({
      tokens: user.messagingToken,
      notification: { title, body },
      android: { notification: { channelId: DEFAULT_CHANNEL_ID } },
      data: {
        notifee: JSON.stringify({
          body,
          title,
          data: target ? { ...data, ...tap } : data,
          android: {
            channelId: DEFAULT_CHANNEL_ID,
          },
        }),
        ...tap,
      },
    });

    const tokensToRemove = await getInvalidTokensFromResult(result, user);
    await removeTokens(tokensToRemove, user);
  } catch (error) {
    logger.error(error);
  }
}

async function getInvalidTokensFromResult(
  result: BatchResponse,
  user: User
): Promise<string[]> {
  const tokensToRemove: string[] = [];
  result.responses.forEach((response, index) => {
    const error = response.error;
    if (error) {
      logger.error(
        "sendNotification: send failed",
        sendFailure(user.messagingToken[index], error)
      );
      // Cleanup the tokens that are not registered anymore.
      if (
        error.code === "messaging/invalid-registration-token" ||
        error.code === "messaging/registration-token-not-registered"
      ) {
        tokensToRemove.push(user.messagingToken[index]);
      }
    } else {
      logger.info("MESSAGE SENT!", response);
    }
  });

  return tokensToRemove;
}

async function removeTokens(
  tokensToRemove: string[],
  user: User
): Promise<void> {
  if (tokensToRemove && tokensToRemove.length) {
    logger.info("Updating user tokens for id", user.uid);
    user.messagingToken = user.messagingToken.filter(
      (token) => !tokensToRemove.includes(token)
    );
    await userCollection
      .doc(user.uid)
      .update({ messagingToken: user.messagingToken });
    logger.info("User tokens updated");
  }
}

/**
 * Creates a notification record for an invited admin and persists it to Firestore.
 */
export async function createInviteNotification(
  user: User,
  invite: InviteEmailPayload
) {
  const notification: Notification = {
    userId: user.uid,
    message: "You have been invited to help manage a home!",
    subject: "Admin Invite",
    date: getTodaysDate(),
    type: "invite",
    read: false,
  };
  return addNotification(notification);
}

// ---------------------------------------------------------------------------
// sendFcmToHouseAdmins — send FCM notifications to a house's money staff
//
// Used by Stripe webhook handlers and scheduled notifications (e.g. overdue
// rent). Errors are logged but never rethrown — notification failures must
// not surface as fatal errors for the caller.
//
// Recipients are uids from util/staffRecipients.ts: the owner and manager role
// records plus the house's superAdminId, never adminIds / superAdminIds (those
// hold admins-record ids, so a manager was never reached). Peer leaders are
// left out, as from every money screen (isHouseMoneyStaff). Per-user FCM
// tokens live in `messagingToken` (string[]) on the user document (see
// `entities/User.ts`). `screen` asks the app to open that screen on a tap
// (PushScreen); the app decides again by role. Logs carry the house id and,
// for a failed send, the error code and device marker (util/fcmLog.ts), never
// the text, uids or tokens. A house with nobody to notify is a warning: on a
// money event the operator would not hear of it.
// ---------------------------------------------------------------------------

export async function sendFcmToHouseAdmins(
  houseId: string,
  title: string,
  body: string,
  screen?: PushScreen
): Promise<void> {
  try {
    await deliverToHouseAdmins(houseId, title, body, screen);
  } catch (err) {
    logger.warn("sendFcmToHouseAdmins error (non-fatal)", {
      houseId,
      err: (err as Error).message,
    });
  }
}

export type { HouseDelivery } from "./staffDelivery";

/**
 * sendFcmToHouseAdmins with the outcome visible, for callers that must not
 * record a notice as delivered when nothing went out (rent disputes). The
 * delivery itself is util/staffDelivery.ts. Throws when the recipients can't
 * be read, so the caller can retry; sendFcmToHouseAdmins swallows that.
 */
export async function deliverToHouseAdmins(
  houseId: string,
  title: string,
  body: string,
  screen?: PushScreen
): Promise<HouseDelivery> {
  const houseDoc = await admin.firestore().collection("houses").doc(houseId).get();
  if (!houseDoc.exists) {
    logger.info("sendFcmToHouseAdmins: house not found", { houseId });
    return { outcome: "noRecipients" };
  }
  const uids = await houseStaffRecipients(houseId, houseDoc.data(), {
    peerLeaders: false,
  });
  return deliverToStaff(houseId, uids, title, body, screen);
}
