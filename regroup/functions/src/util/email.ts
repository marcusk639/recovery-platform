import { Email } from "../entities/Email";
import sendgrid from "@sendgrid/mail";
import type { MailDataRequired } from "@sendgrid/helpers/classes/mail";
import { logger } from "firebase-functions";
import { isEmailFreeEmulator } from "./emulatorFaults";

export const regroupEmail = "admin@regroup-app.com";

let sgInitialized = false;
function initSendGrid() {
  if (!sgInitialized) {
    sendgrid.setApiKey(process.env.SENDGRID_API_KEY!);
    sgInitialized = true;
  }
}

/**
 * Sends an email via SendGrid.
 * Errors are caught and logged rather than propagated to the caller. Resolves
 * true once SendGrid accepts the message and false when the send failed, for
 * a caller whose user must hear about it (createInvitation).
 * In the e2e and payment-suite emulators (demo-regroup-e2e,
 * demo-regroup-payments; isEmailFreeEmulator), which have no SendGrid key,
 * nothing is sent and it resolves true, so the portal browser tests, Maestro
 * flows and payment suite rows that invite still get an invitation.
 */
export const sendEmail = async (email: Email): Promise<boolean> => {
  if (isEmailFreeEmulator()) return true;
  initSendGrid();
  try {
    const emailData: MailDataRequired = {
      to: email.to,
      from: email.from || regroupEmail,
      text: email.text,
      subject: email.subject,
      ...(email.html ? { html: email.html } : {}),
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
      ...(email.clickTracking === false
        ? { trackingSettings: { clickTracking: { enable: false, enableText: false } } }
        : {}),
    };

    await sendgrid.send(emailData);
    return true;
  } catch (error) {
    // Allowlist, never the whole error. A SendGrid ResponseError carries
    // response.body and request, and its `message` echoes the recipient
    // address and the message text — so `message` is deliberately excluded.
    // `field` and `help` describe the API contract, not the payload, and are
    // what actually distinguishes a bad sender identity from a bad field or a
    // revoked key. Logged at error level so a severity-based alert can fire;
    // a send failure is swallowed here, so the log is the only signal there is.
    const err = error as
      | {
          code?: unknown;
          name?: unknown;
          response?: { body?: { errors?: { field?: unknown; help?: unknown }[] } };
        }
      | null
      | undefined;
    logger.error("There was an error sending the email", {
      code: err?.code,
      name: err?.name,
      errors: (err?.response?.body?.errors ?? []).map((e) => ({
        field: e?.field,
        help: e?.help,
      })),
    });
    return false;
  }
};
