/**
 * Money-staff pushes with their outcome visible, for callers that must not
 * record a notice as delivered when nothing went out (rent disputes, a
 * manager's refund told to the owner). Decided from FCM's per-token results.
 *
 * Logs carry the house id and, for a failed send, the error code and device
 * marker (util/fcmLog.ts), never the text, uids or tokens.
 */
import admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { sendFailure } from './fcmLog';
import { pushData, type PushScreen } from './pushTarget';

/** The channel the app creates at startup (regroup/mobile notifications/service.ts). */
export const DEFAULT_CHANNEL_ID = 'default-channel-id';

/**
 * What a push achieved. `noRecipients`: nobody can be reached (no staff, no
 * tokens, or every token is dead for good), so a retry would change nothing.
 * `failed`: every send failed and at least one for a reason that may pass, so
 * a retry may deliver.
 */
export type HouseDelivery =
  | { outcome: 'sent'; sent: number }
  | { outcome: 'failed'; failed: number }
  | { outcome: 'noRecipients' };

/**
 * FCM errors that mean the token will never work again, as firebase-admin 13
 * reports them: the device unregistered, the token is malformed
 * (invalid-argument), or it belongs to another Firebase project
 * (mismatched-credential).
 */
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-argument',
  'messaging/mismatched-credential',
]);

interface UserMessagingFields {
  messagingToken?: string[] | string;
}

/** The FCM tokens of these users; anything but a non-empty string is dropped. */
async function tokensOf(houseId: string, uids: readonly string[]): Promise<string[]> {
  const db = admin.firestore();
  const userDocs = await Promise.all(uids.map((uid) => db.collection('users').doc(uid).get()));
  // firebase-admin throws on a non-string token before sending, which would
  // fail the whole push.
  const tokens: string[] = [];
  let dropped = 0;
  const take = (value: unknown) => {
    if (typeof value === 'string' && value !== '') tokens.push(value);
    else dropped += 1;
  };
  userDocs.forEach((doc) => {
    if (!doc.exists) return;
    const messagingToken: unknown = ((doc.data() ?? {}) as UserMessagingFields).messagingToken;
    if (!messagingToken) return;
    if (Array.isArray(messagingToken)) messagingToken.forEach(take);
    else take(messagingToken);
  });
  if (dropped > 0) {
    logger.warn('sendFcmToHouseAdmins: unusable tokens dropped', { houseId, dropped });
  }
  return tokens;
}

/**
 * Pushes to these staff uids about the house. Throws when the user docs can't
 * be read, so the caller can retry.
 */
export async function deliverToStaff(
  houseId: string,
  uids: readonly string[],
  title: string,
  body: string,
  screen?: PushScreen,
): Promise<HouseDelivery> {
  if (uids.length === 0) {
    logger.warn('sendFcmToHouseAdmins: no staff to notify', { houseId });
    return { outcome: 'noRecipients' };
  }
  const tokens = await tokensOf(houseId, uids);
  if (tokens.length === 0) {
    logger.info('sendFcmToHouseAdmins: no FCM tokens for admins', { houseId });
    return { outcome: 'noRecipients' };
  }

  const messaging = admin.messaging();
  const results = await Promise.allSettled(
    tokens.map((token) =>
      messaging.send({
        token,
        notification: { title, body },
        android: { notification: { channelId: DEFAULT_CHANNEL_ID } },
        ...(screen ? { data: pushData({ screen, houseId }) } : {}),
      }),
    ),
  );
  let sent = 0;
  let retryable = 0;
  let authProblem = false;
  const codes = new Set<string>();
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      sent += 1;
      return;
    }
    logger.warn('sendFcmToHouseAdmins: token send failed (non-fatal)', {
      houseId,
      ...sendFailure(tokens[i], result.reason),
    });
    const code = (result.reason as { code?: unknown } | null)?.code;
    if (typeof code === 'string') codes.add(code);
    // APNs or FCM credentials rejected: retryable (a retry delivers once
    // fixed), but loud, so someone fixes it.
    if (code === 'messaging/third-party-auth-error') authProblem = true;
    if (!(typeof code === 'string' && DEAD_TOKEN_CODES.has(code))) retryable += 1;
  });
  if (authProblem) {
    logger.error('sendFcmToHouseAdmins: push auth problem (APNs or FCM credentials)', {
      houseId,
      code: 'messaging/third-party-auth-error',
    });
  }
  if (sent > 0) return { outcome: 'sent', sent };
  // firebase-admin also reports a project-wide PERMISSION_DENIED (IAM, or the
  // FCM API off) as mismatched-credential. Every token failing that way is an
  // outage, not a house with only foreign tokens: retry, and say so loudly.
  if (codes.size === 1 && codes.has('messaging/mismatched-credential')) {
    logger.error('sendFcmToHouseAdmins: push credentials rejected for every token', {
      houseId,
      code: 'messaging/mismatched-credential',
    });
    return { outcome: 'failed', failed: results.length };
  }
  return retryable > 0 ? { outcome: 'failed', failed: retryable } : { outcome: 'noRecipients' };
}
