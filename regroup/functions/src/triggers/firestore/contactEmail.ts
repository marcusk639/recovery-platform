import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { contactCollection } from "../../api/firestore";
import { SENDGRID_API_KEY } from "../../config";
import { regroupEmail, sendEmail } from "../../util/email";
import { eventAgeMinutes, isStaleEvent } from "../../util/eventAge";
import { enforceAccountRateLimit } from "../../util/rateLimit";
import {
  buildContactEmail,
  isPlausibleEmail,
  parseContactSubmission,
} from "../../util/contactSubmission";

/**
 * Where contact-form submissions go. Defaults to admin@regroup-app.com, the
 * address the site's contact page, privacy policy and terms publish. To
 * route the form elsewhere, add SUPPORT_EMAIL to scripts/stripe-prices.env:
 * env:write copies every key into functions/.env.<project>, which is never
 * hand-edited.
 *
 * A plain env var, like the rest of this codebase's config, not a
 * `defineString` param: the CLI resolves a param only from a .env file and
 * otherwise prompts, so a non-interactive deploy (no TTY, --non-interactive,
 * or an agent) would fail for every function in the codebase.
 */

/**
 * One limit for the whole form: it is unauthenticated, so there is no account
 * to count per. It bounds the SendGrid spend and the support inbox, not the
 * Firestore writes (the rules cap each doc's size; App Check would cap the
 * rate). Over the limit, the event is retried, not dropped: anyone can write
 * the form, so junk can use up a window, and a real message that arrives then
 * is sent once a later window has room. A flood that outlasts the retry cutoff
 * leaves the doc `failed` (logged at error), still readable in the console.
 */
const CONTACT_RATE_LIMIT = {
  bucket: "contactEmail",
  max: 30,
  windowMs: 60 * 60 * 1000,
  message: "Too many contact-form submissions.",
};
const RATE_LIMIT_KEY = "contact-form";

/** Statuses after which the doc is never emailed again. */
const FINAL = new Set(["sent", "rejected", "failed"]);

function supportAddress(): string {
  const configured = (process.env.SUPPORT_EMAIL ?? "").trim();
  if (configured === "") return regroupEmail;
  if (isPlausibleEmail(configured)) return configured;
  logger.error("contact_email.bad_support_address");
  return regroupEmail;
}

/**
 * Emails each website contact-form submission (`contact/{contactId}`, written
 * by regroup/web's ContactService) to support, with reply-to set to the
 * submitter when their address is usable. An unusable one is shown, flagged,
 * with no reply-to: the message is not dropped over a typo in the address.
 *
 * Retried: a failed send (sendEmail resolves false) or a submission over the
 * limit throws, and the event is redelivered until it is older than
 * util/eventAge's cutoff, when the doc is marked `failed`. The doc records its
 * progress in `emailStatus`: `rejected` (no message, `emailRejectReason`)
 * directly; otherwise `pending` once counted against the limit (a retry is not
 * counted again), then `sent`, or `failed` at the cutoff. A doc in a final
 * state is skipped, so a redelivery after a successful send sends nothing. Delivery is still at-least-once: a crash between the send and the
 * `sent` write, or two deliveries of one event running at once, sends twice.
 *
 * Logs ids and reasons only, never the message, name or address.
 */
export const sendContactEmail = onDocumentCreated(
  { document: "contact/{contactId}", secrets: [SENDGRID_API_KEY], retry: true },
  async (event) => {
    const { contactId } = event.params;
    if (!event.data) return;

    // The stored doc, not the event payload: a retry must see `emailStatus`.
    const ref = contactCollection.doc(contactId);
    const snap = await ref.get();
    const stored = snap.data();
    if (!snap.exists || !stored) return;
    const status = stored.emailStatus;
    if (typeof status === "string" && FINAL.has(status)) return;

    if (isStaleEvent(event.time)) {
      // Given up (SendGrid kept refusing, or the limiter was down): the doc is
      // marked so support can find it, and is never emailed.
      logger.error("contact_email.stale_event", {
        contactId,
        ageMinutes: eventAgeMinutes(event.time),
      });
      await ref.update({ emailStatus: "failed" });
      return;
    }

    const parsed = parseContactSubmission(stored);
    if (!parsed.ok) {
      logger.warn("contact_email.rejected", { contactId, reason: parsed.reason });
      await ref.update({ emailStatus: "rejected", emailRejectReason: parsed.reason });
      return;
    }

    if (status !== "pending") {
      if (!(await countSubmission(contactId))) {
        // Not final: the limiter does not count a refused submission, so a
        // redelivery is counted in a later window and sent then.
        throw new Error(`contact_email.throttled: ${contactId}`);
      }
      await ref.update({ emailStatus: "pending" });
    }

    const sent = await sendEmail(buildContactEmail(parsed.value, supportAddress(), contactId));
    if (!sent) {
      // sendEmail has logged SendGrid's reason. Throwing retries the event.
      throw new Error(`contact_email.send_failed: ${contactId}`);
    }
    await ref.update({ emailStatus: "sent", emailedAt: new Date().toISOString() });
    logger.info("contact_email.sent", { contactId });
  },
);

/**
 * Counts the submission against the form-wide limit: false when over it. A
 * limiter that cannot be read throws, so the event retries.
 */
async function countSubmission(contactId: string): Promise<boolean> {
  try {
    await enforceAccountRateLimit(RATE_LIMIT_KEY, CONTACT_RATE_LIMIT);
    return true;
  } catch (err) {
    if (err instanceof HttpsError && err.code === "resource-exhausted") {
      logger.warn("contact_email.throttled", { contactId });
      return false;
    }
    throw err;
  }
}
