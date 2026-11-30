/**
 * The website's public contact form (S6): validation and the support email.
 *
 * Anyone can write `contact/{id}` (firestore.rules caps the fields and their
 * lengths), so every field is untrusted. Name and subject are flattened to one
 * line, so neither can carry a header into the email; the message keeps its
 * line breaks; the email is plain text only, so nothing in it renders as HTML.
 */
import type { Email } from "../entities/Email";
import { regroupEmail } from "./email";

/** Must match the `contact` rule in mobile/firebase/firestore.rules. */
export const CONTACT_LIMITS = {
  name: 200,
  email: 254,
  subject: 200,
  message: 5000,
} as const;

export interface ContactSubmission {
  name: string;
  /** The address as given, one line; flagged when it is not usable. */
  email: string;
  subject: string;
  message: string;
  /** The submitter's address, or null when it is not one SendGrid can reply to. */
  replyTo: string | null;
}

// An unusable address is not a reason: the web form and the rule accept some
// the server does not (`jane@gmailcom`), and the message still reaches support.
export type ContactRejectReason = "not_object" | "empty_message";

export type ParsedContact =
  | { ok: true; value: ContactSubmission }
  | { ok: false; reason: ContactRejectReason };

// One address only: no whitespace, control characters, or the characters that
// separate or quote addresses (a comma would turn reply-to into a list, and an
// address SendGrid refuses is retried until the event goes stale).
const ADDR_CHAR = '[^\\s\\u0000-\\u001f\\u007f-\\u009f@<>"(),;:\\[\\]\\\\]';
const EMAIL_RE = new RegExp(`^${ADDR_CHAR}+@${ADDR_CHAR}+\\.${ADDR_CHAR}+$`);

/** A deliverable-looking address: one @, a dotted domain, nothing that separates addresses. */
export function isPlausibleEmail(value: string): boolean {
  return value.length <= CONTACT_LIMITS.email && EMAIL_RE.test(value);
}

// Control characters (C0, DEL, C1). The message keeps \n and \t.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** One line: every run of whitespace or control characters becomes a space. */
function oneLine(value: unknown, max: number, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const flat = value.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  return flat === "" ? fallback : flat.slice(0, max);
}

function messageText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, (c) => (c === "\n" || c === "\t" ? c : ""))
    .trim()
    .slice(0, CONTACT_LIMITS.message);
}

export function parseContactSubmission(data: unknown): ParsedContact {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, reason: "not_object" };
  }
  const raw = data as Record<string, unknown>;
  const message = messageText(raw.message);
  if (message === "") return { ok: false, reason: "empty_message" };
  const address = typeof raw.email === "string" ? raw.email.trim() : "";
  const replyTo = isPlausibleEmail(address) ? address : null;
  return {
    ok: true,
    value: {
      name: oneLine(raw.name, CONTACT_LIMITS.name, "(no name)"),
      email:
        replyTo ??
        `${oneLine(raw.email, CONTACT_LIMITS.email, "(none)")} (not a usable address, no reply-to)`,
      subject: oneLine(raw.subject, CONTACT_LIMITS.subject, "(no subject)"),
      message,
      replyTo,
    },
  };
}

/**
 * The email to support. Sent from the verified sender (SendGrid refuses any
 * other from address), with reply-to set to the submitter so support can
 * answer directly. Carries the doc path so a reply can be traced to it; the id
 * is client-chosen, so it is flattened to one line too.
 */
export function buildContactEmail(
  contact: ContactSubmission,
  to: string,
  contactId: string,
): Email {
  return {
    to,
    from: regroupEmail,
    ...(contact.replyTo ? { replyTo: contact.replyTo } : {}),
    subject: `Regroup contact form: ${contact.subject}`,
    text: [
      "A message from the contact form on the Regroup website.",
      "",
      `Name: ${contact.name}`,
      `Email: ${contact.email}`,
      `Subject: ${contact.subject}`,
      "",
      contact.message,
      "",
      `Firestore: contact/${oneLine(contactId, 1500, "(no id)")}`,
    ].join("\n"),
  };
}
