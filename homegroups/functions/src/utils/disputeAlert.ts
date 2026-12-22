import * as logger from "firebase-functions/logger";
import type Stripe from "stripe";
import { db } from "./firebase";

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] as string,
  );

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Emails every super admin (users with role "superAdmin", as
 * setUserAsSuperAdmin writes it) about a new dispute. A dispute is answered
 * in the Stripe dashboard by its evidence due date or it is lost, so this
 * goes out even to admins who turned off notifications. The email names the
 * group, never the donor. Resolves how many emails went out; failures are
 * logged, and the caller decides whether to retry.
 */
export async function alertSuperAdminsOfDispute(
  dispute: Stripe.Dispute,
  groupId: string | null,
): Promise<number> {
  const [admins, group] = await Promise.all([
    db.collection("users").where("role", "==", "superAdmin").get(),
    groupId ? db.collection("groups").doc(groupId).get() : null,
  ]);
  const emails = admins.docs
    .map((doc) => doc.data()?.email)
    .filter((email): email is string => typeof email === "string" && !!email);
  if (emails.length === 0) {
    logger.error("Dispute alert not sent: no super admin email on file", {
      disputeId: dispute.id,
    });
    return 0;
  }

  const groupName = group?.exists ? String(group.data()?.name ?? "") : "";
  const what = groupId
    ? `a card donation to ${escapeHtml(groupName || groupId)}`
    : "a charge not matched to a group donation";
  const dueBy = dispute.evidence_details?.due_by;
  const mode = dispute.livemode ? "" : "test/";
  const url = `https://dashboard.stripe.com/${mode}disputes/${dispute.id}`;
  const html = `
    <p>A ${dollars(dispute.amount)} dispute (${escapeHtml(dispute.reason)}) was opened on ${what}.</p>
    <p>Evidence is due by ${dueBy ? new Date(dueBy * 1000).toUTCString() : "the date shown in Stripe"}.
    Stripe has already taken the disputed amount and its fee from the platform balance.</p>
    <p><a href="${url}">Respond in the Stripe dashboard</a> (${url})</p>`;

  // Loaded on use, like stripeUtils, so importing this module does not
  // initialise SendGrid.
  const { sendEmail } = await import("./email");
  let sent = 0;
  for (const to of emails) {
    try {
      await sendEmail({
        to,
        subject: `Stripe dispute: ${dollars(dispute.amount)} needs a response`,
        html,
      });
      sent++;
    } catch (error) {
      logger.error("Dispute alert email failed", {
        disputeId: dispute.id,
        error: error instanceof Error ? error.message : "unknown error",
      });
    }
  }
  return sent;
}
