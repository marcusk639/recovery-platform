import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { onCall, HttpsError } from '../util/sentry/https';
import { SENDGRID_API_KEY } from '../config';
import { sendEmail, regroupEmail } from '../util/email';
import { escapeHtml } from '../util/escapeHtml';
import { AccountRateLimit, enforceAccountRateLimit } from '../util/rateLimit';
import { refuseDemoAccount } from '../util/demoAccount';
import { parseInput } from '../validation';

/** A name longer than this is refused, so a call can't carry a long message. */
export const CONFIRMATION_NAME_MAX = 80;

/**
 * Letters (any script), spaces and the punctuation names use. No digits,
 * slashes, colons, "@" or line breaks, so the name can't carry a link, an
 * address or a second paragraph into a mail sent from Regroup's address.
 */
const NAME_CHARS = /^[\p{L}\p{M}' .-]+$/u;

const sendConfirmationEmailSchema = z.object({
  email: z.string().email(),
  // Still required on the wire for the existing web wrapper, but ignored: the
  // link is built here (D20), never taken from the client.
  dynamicLink: z.string().min(1),
  name: z.string().trim().min(1).max(CONFIRMATION_NAME_MAX).regex(NAME_CHARS),
});

export const CONFIRMATION_EMAIL_RATE_LIMIT: AccountRateLimit = {
  bucket: 'sendConfirmationEmail',
  max: 3,
  windowMs: 60 * 60 * 1000,
  message: "We've sent several confirmation emails in the last hour.",
};

/**
 * Sends the caller a "Confirm your Regroup email" message for their own
 * address (D20). Anyone can create an unverified password account for an
 * address nobody has registered, so the caller's token email alone does not
 * stop this being aimed at a stranger. Therefore the link is Firebase's own
 * email-verification link for that account (generateEmailVerificationLink),
 * the same mail Firebase itself would send, never a client URL; the name is
 * HTML-escaped and capped; and each account may send CONFIRMATION_EMAIL_RATE_LIMIT
 * a window. Nothing in the apps calls this today (an unused web wrapper);
 * deleting it is an owner follow-up.
 */
export const sendConfirmationEmail = onCall({ secrets: [SENDGRID_API_KEY] }, async (request) => {
  refuseDemoAccount(request.auth);
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
  const { email, name } = parseInput(sendConfirmationEmailSchema, request.data);
  // Only to the caller's own address.
  const callerEmail = (request.auth.token as Record<string, unknown>).email;
  if (typeof callerEmail !== 'string' || callerEmail.toLowerCase() !== email.toLowerCase()) {
    throw new HttpsError(
      'permission-denied',
      'Confirmation emails can only be sent to your own address',
    );
  }
  await enforceAccountRateLimit(request.auth.uid, CONFIRMATION_EMAIL_RATE_LIMIT);

  let link: string;
  try {
    link = await admin.auth().generateEmailVerificationLink(callerEmail);
  } catch (error) {
    logger.error('sendConfirmationEmail: verification link not generated', {
      uid: request.auth.uid,
      code: (error as { code?: unknown })?.code ?? null,
    });
    throw new HttpsError('internal', "We couldn't send the confirmation email. Please try again.");
  }

  const safeName = escapeHtml(name);
  const href = escapeHtml(link);
  const html = [
    '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">',
    '<h2 style="color: #333; text-align: center;">Confirm Your Email</h2>',
    '<p style="font-size: 16px; line-height: 1.5; color: #555;">',
    `Hi ${safeName}, please confirm your email address to get started with Regroup.`,
    '</p>',
    '<div style="text-align: center; margin: 30px 0;">',
    `<a href="${href}" style="background-color: #007bff; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; font-size: 16px; font-weight: bold; display: inline-block;">`,
    'Confirm Email',
    '</a>',
    '</div>',
    '<p style="font-size: 14px; color: #666; text-align: center;">',
    "If the button doesn't work, copy and paste this link into your browser:<br>",
    `<a href="${href}" style="color: #007bff; word-break: break-all;">${href}</a>`,
    '</p>',
    '<hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">',
    '<p style="font-size: 12px; color: #999; text-align: center;">',
    'This email was sent by Regroup: Sober Living App',
    '</p>',
    '</div>',
  ].join('');

  const accepted = await sendEmail({
    to: callerEmail,
    from: regroupEmail,
    subject: 'Confirm your Regroup email',
    text: `Hi ${name}, confirm your email by visiting: ${link}`,
    html,
    // The link carries a one-time code; SendGrid must not rewrite it.
    clickTracking: false,
  });
  // sendEmail logs the SendGrid error and resolves false.
  if (!accepted) {
    throw new HttpsError("unavailable", "We couldn't send the confirmation email. Please try again.");
  }
});
