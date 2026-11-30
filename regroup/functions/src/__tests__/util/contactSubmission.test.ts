// util/contactSubmission: validation and the support email for the website's
// public contact form (S6). The form is unauthenticated, so every field is
// untrusted input.
import {
  CONTACT_LIMITS,
  buildContactEmail,
  isPlausibleEmail,
  parseContactSubmission,
} from "../../util/contactSubmission";

const valid = {
  name: "  Jane Doe ",
  email: " jane@example.com ",
  subject: " Billing question ",
  message: "  Hello,\nI have a question.  ",
};

describe("parseContactSubmission", () => {
  it("trims every field of a valid submission", () => {
    expect(parseContactSubmission(valid)).toEqual({
      ok: true,
      value: {
        name: "Jane Doe",
        email: "jane@example.com",
        subject: "Billing question",
        message: "Hello,\nI have a question.",
        replyTo: "jane@example.com",
      },
    });
  });

  it.each([
    ["not an object", null],
    ["an array", [valid]],
    ["a string", "hello"],
  ])("rejects a payload that is %s", (_label, data) => {
    expect(parseContactSubmission(data)).toEqual({ ok: false, reason: "not_object" });
  });

  it.each([
    ["missing", undefined],
    ["not a string", 42],
    ["without an @", "jane.example.com"],
    ["with a space", "jane doe@example.com"],
    ["without a domain dot", "jane@example"],
    ["with angle brackets", "<jane@example.com>"],
    ["a list (comma)", "a@b.co,x@y.co"],
    ["a list (semicolon)", "a@b.co;x@y.co"],
    ["with a comment", "jane(x)@example.com"],
    ["with square brackets", "jane@[127.0.0.1]"],
    ["with a backslash", "ja\\ne@example.com"],
    ["with a colon", "mailto:jane@example.com"],
    ["with a control character", "jane\u0007@example.com"],
    ["with a C1 control character", "ja\u0085ne@example.com"],
    ["too long", `${"a".repeat(250)}@x.com`],
  ])("keeps the message but gives no reply-to for an email that is %s", (_label, email) => {
    // Not rejected: the web form accepts addresses the server does not, and the
    // submitter would be told it was sent while support never saw it.
    const parsed = parseContactSubmission({ ...valid, email });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.replyTo).toBeNull();
    expect(parsed.value.email).toContain("(not a usable address, no reply-to)");
    expect(parsed.value.email).not.toMatch(/[\r\n\u0000-\u001f\u007f-\u009f]/);
    expect(parsed.value.message).toBe("Hello,\nI have a question.");
  });

  it.each([
    ["missing", undefined],
    ["blank", "   \n "],
    ["not a string", { text: "hi" }],
  ])("rejects a message that is %s", (_label, message) => {
    expect(parseContactSubmission({ ...valid, message })).toEqual({
      ok: false,
      reason: "empty_message",
    });
  });

  it("fills a missing or non-string name and subject", () => {
    const parsed = parseContactSubmission({ email: "a@b.co", message: "hi", name: 7 });
    expect(parsed).toEqual({
      ok: true,
      value: {
        name: "(no name)",
        email: "a@b.co",
        subject: "(no subject)",
        message: "hi",
        replyTo: "a@b.co",
      },
    });
  });

  it("puts name and subject on one line, so neither can add an email header", () => {
    const parsed = parseContactSubmission({
      ...valid,
      name: "Jane\r\nBcc: victim@x.com",
      subject: "Hi\n\tthere\u0000",
    });
    expect(parsed.ok && parsed.value.name).toBe("Jane Bcc: victim@x.com");
    expect(parsed.ok && parsed.value.subject).toBe("Hi there");
  });

  it("keeps line breaks in the message but drops other control characters", () => {
    const parsed = parseContactSubmission({ ...valid, message: "a\r\nb\u0007c\td" });
    expect(parsed.ok && parsed.value.message).toBe("a\nbc\td");
  });

  it("caps each field at its limit", () => {
    const parsed = parseContactSubmission({
      email: "a@b.co",
      name: "n".repeat(500),
      subject: "s".repeat(500),
      message: "m".repeat(9000),
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.name).toHaveLength(CONTACT_LIMITS.name);
    expect(parsed.value.subject).toHaveLength(CONTACT_LIMITS.subject);
    expect(parsed.value.message).toHaveLength(CONTACT_LIMITS.message);
  });

  it("uses the same limits as the Firestore rules", () => {
    expect(CONTACT_LIMITS).toEqual({ name: 200, email: 254, subject: 200, message: 5000 });
  });
});

describe("isPlausibleEmail", () => {
  it("accepts an ordinary address and refuses a blank one", () => {
    expect(isPlausibleEmail("support@regroup-app.com")).toBe(true);
    expect(isPlausibleEmail("")).toBe(false);
  });

  it("refuses C1 control characters, which the other fields strip too", () => {
    expect(isPlausibleEmail("ja\u0085ne@example.com")).toBe(false);
    expect(isPlausibleEmail("ja\u009bne@example.com")).toBe(false);
  });
});

describe("buildContactEmail", () => {
  const parsed = parseContactSubmission(valid);
  const value = parsed.ok ? parsed.value : (undefined as never);

  it("goes to the support address from the verified sender, replying to the submitter", () => {
    const email = buildContactEmail(value, "support@regroup-app.com", "contact-1");
    expect(email.to).toBe("support@regroup-app.com");
    expect(email.from).toBe("admin@regroup-app.com");
    expect(email.replyTo).toBe("jane@example.com");
  });

  it("prefixes the subject and carries every field and the doc id in the body", () => {
    const email = buildContactEmail(value, "support@regroup-app.com", "contact-1");
    expect(email.subject).toBe("Regroup contact form: Billing question");
    expect(email.text).toContain("Jane Doe");
    expect(email.text).toContain("jane@example.com");
    expect(email.text).toContain("Hello,\nI have a question.");
    expect(email.text).toContain("contact/contact-1");
  });

  it("has no reply-to when the submitter's address is not usable", () => {
    const bad = parseContactSubmission({ ...valid, email: "jane@gmailcom" });
    if (!bad.ok) throw new Error("expected a parsed submission");
    const email = buildContactEmail(bad.value, "support@regroup-app.com", "c");
    expect(email).not.toHaveProperty("replyTo");
    expect(email.text).toContain("Email: jane@gmailcom (not a usable address, no reply-to)");
  });

  it("puts the client-chosen doc id on one line", () => {
    const email = buildContactEmail(value, "support@regroup-app.com", "x\n\nFake: line");
    expect(email.text).toContain("Firestore: contact/x Fake: line");
    expect(email.text).not.toContain("\nFake: line");
  });

  it("sends plain text only, so nothing in the message is rendered as HTML", () => {
    const email = buildContactEmail(
      { ...value, message: "<img src=x onerror=alert(1)>" },
      "support@regroup-app.com",
      "c",
    );
    expect(email.html).toBeUndefined();
  });
});
