// triggers/firestore/contactEmail: emails each website contact-form submission
// to support (S6). sendEmail and the rate limiter are mocked; the contact doc
// is a small in-memory stand-in.
import { HttpsError } from "firebase-functions/v2/https";

jest.mock("firebase-functions/v2/firestore", () => ({
  onDocumentCreated: jest.fn((opts: unknown, handler: unknown) => {
    (globalThis as any).__contactTriggerOptions = opts;
    return handler;
  }),
}));

jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// Records declared params on globalThis: they are declared at import time,
// before beforeEach's clearAllMocks could wipe calls recorded on the mock.
jest.mock("firebase-functions/params", () => ({
  defineString: jest.fn((name: string) => {
    ((globalThis as any).__contactParams ??= []).push(name);
    return { value: () => process.env.SUPPORT_EMAIL ?? "" };
  }),
}));

jest.mock("../../config", () => ({ SENDGRID_API_KEY: "SENDGRID_API_KEY" }));

const mockSendEmail = jest.fn();
jest.mock("../../util/email", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
  regroupEmail: "admin@regroup-app.com",
}));

const mockRateLimit = jest.fn();
jest.mock("../../util/rateLimit", () => ({
  enforceAccountRateLimit: (...args: unknown[]) => mockRateLimit(...args),
}));

let mockStored: Record<string, unknown> | undefined;
const mockContactUpdate = jest.fn(async (patch: Record<string, unknown>) => {
  mockStored = { ...mockStored, ...patch };
});
jest.mock("../../api/firestore", () => ({
  contactCollection: {
    doc: () => ({
      get: async () => ({ exists: mockStored !== undefined, data: () => mockStored }),
      update: (patch: Record<string, unknown>) => mockContactUpdate(patch),
    }),
  },
}));

import { logger } from "firebase-functions";
import { sendContactEmail } from "../../triggers/firestore/contactEmail";

const SUBMISSION = {
  name: "Jane Doe",
  email: "jane@example.com",
  subject: "Billing question",
  message: "My private message about rent",
};

const run = (data: Record<string, unknown> | undefined = SUBMISSION, time?: string) =>
  (sendContactEmail as unknown as (e: unknown) => Promise<void>)({
    data: data && { data: () => data, id: "contact-1" },
    params: { contactId: "contact-1" },
    time: time ?? new Date().toISOString(),
  });

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.SUPPORT_EMAIL;
  mockStored = { ...SUBMISSION };
  mockSendEmail.mockResolvedValue(true);
  mockRateLimit.mockResolvedValue(undefined);
});

describe("sendContactEmail", () => {
  it("is a retried onCreate trigger on contact/{contactId} with the SendGrid secret", () => {
    expect((globalThis as any).__contactTriggerOptions).toEqual({
      document: "contact/{contactId}",
      secrets: ["SENDGRID_API_KEY"],
      retry: true,
    });
  });

  it("emails the submission to support and marks the doc sent", async () => {
    await run();

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const email = mockSendEmail.mock.calls[0][0];
    expect(email).toMatchObject({
      to: "admin@regroup-app.com",
      from: "admin@regroup-app.com",
      replyTo: "jane@example.com",
      subject: "Regroup contact form: Billing question",
    });
    expect(email.text).toContain("My private message about rent");
    expect(mockStored).toMatchObject({ emailStatus: "sent" });
    expect(typeof mockStored?.emailedAt).toBe("string");
  });

  it("declares no deploy param, so a non-interactive deploy needs no value for it", () => {
    // firebase-tools resolves a param only from a .env file and otherwise
    // prompts; with no TTY (or under an agent) the whole codebase's deploy fails.
    expect((globalThis as any).__contactParams ?? []).toEqual([]);
  });

  it("sends to SUPPORT_EMAIL when it is configured", async () => {
    process.env.SUPPORT_EMAIL = " help@regroup-app.com ";
    await run();
    expect(mockSendEmail.mock.calls[0][0].to).toBe("help@regroup-app.com");
  });

  it("sends to the site's published address when SUPPORT_EMAIL is unset or blank", async () => {
    await run();
    process.env.SUPPORT_EMAIL = "   ";
    mockStored = { ...SUBMISSION };
    await run();
    expect(mockSendEmail.mock.calls.map((c) => c[0].to)).toEqual([
      "admin@regroup-app.com",
      "admin@regroup-app.com",
    ]);
    expect(logger.error).not.toHaveBeenCalledWith("contact_email.bad_support_address");
  });

  it("falls back to the site's published address when SUPPORT_EMAIL is not an email", async () => {
    process.env.SUPPORT_EMAIL = "not-an-email";
    await run();
    expect(mockSendEmail.mock.calls[0][0].to).toBe("admin@regroup-app.com");
    expect(logger.error).toHaveBeenCalledWith("contact_email.bad_support_address");
  });

  it("counts each new submission against one form-wide limit", async () => {
    await run();
    expect(mockRateLimit).toHaveBeenCalledWith(
      "contact-form",
      expect.objectContaining({ bucket: "contactEmail", max: 30, windowMs: 60 * 60 * 1000 }),
    );
  });

  it.each(["sent", "rejected", "failed"])(
    "does nothing for a doc already %s (a redelivered event)",
    async (emailStatus) => {
      mockStored = { ...SUBMISSION, emailStatus };
      await run();
      expect(mockSendEmail).not.toHaveBeenCalled();
      expect(mockRateLimit).not.toHaveBeenCalled();
      expect(mockContactUpdate).not.toHaveBeenCalled();
    },
  );

  it("emails a submission whose address is not usable, without a reply-to", async () => {
    mockStored = { ...SUBMISSION, email: "jane@gmailcom" };
    await run();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0]).not.toHaveProperty("replyTo");
    expect(mockSendEmail.mock.calls[0][0].text).toContain("My private message about rent");
    expect(mockStored).toMatchObject({ emailStatus: "sent" });
  });

  it("marks a submission with no message rejected without emailing or counting it", async () => {
    mockStored = { ...SUBMISSION, message: "  \n " };
    await run();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockRateLimit).not.toHaveBeenCalled();
    expect(mockStored).toMatchObject({ emailStatus: "rejected", emailRejectReason: "empty_message" });
  });

  it("throws, so the event retries, for a submission over the limit, and leaves it unmarked", async () => {
    // Anyone can write the form, so junk can use up a window; a real message
    // that arrives then must not be dropped.
    mockRateLimit.mockRejectedValue(new HttpsError("resource-exhausted", "slow down"));
    await expect(run()).rejects.toThrow(/contact_email.throttled/);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockStored?.emailStatus).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith("contact_email.throttled", { contactId: "contact-1" });
  });

  it("sends a throttled submission on a redelivery once the window has room", async () => {
    mockRateLimit.mockRejectedValueOnce(new HttpsError("resource-exhausted", "slow down"));
    await expect(run()).rejects.toThrow();
    await run();
    expect(mockRateLimit).toHaveBeenCalledTimes(2);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockStored).toMatchObject({ emailStatus: "sent" });
  });

  it("marks a submission still throttled at the retry cutoff failed, at error", async () => {
    await run(SUBMISSION, new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString());
    expect(mockRateLimit).not.toHaveBeenCalled();
    expect(mockStored).toMatchObject({ emailStatus: "failed" });
    expect(logger.error).toHaveBeenCalledWith(
      "contact_email.stale_event",
      expect.objectContaining({ contactId: "contact-1" }),
    );
  });

  it("throws, so the event retries, when the limit cannot be checked", async () => {
    mockRateLimit.mockRejectedValue(new HttpsError("unavailable", "down"));
    await expect(run()).rejects.toThrow();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockStored?.emailStatus).toBeUndefined();
  });

  it("throws, so the event retries, when SendGrid refuses the email", async () => {
    mockSendEmail.mockResolvedValue(false);
    await expect(run()).rejects.toThrow(/contact_email.send_failed/);
    expect(mockStored).toMatchObject({ emailStatus: "pending" });
  });

  it("sends on the retry after a failed send without counting the submission twice", async () => {
    mockStored = { ...SUBMISSION, emailStatus: "pending" };
    await run();
    expect(mockRateLimit).not.toHaveBeenCalled();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockStored).toMatchObject({ emailStatus: "sent" });
  });

  it("validates the stored doc, not the event payload", async () => {
    // The event payload is the doc at create; the stored doc is what a retry sees.
    mockStored = { ...SUBMISSION, message: "stored" };
    await run({ ...SUBMISSION, message: "payload" });
    expect(mockSendEmail.mock.calls[0][0].text).toContain("stored");
  });

  it("gives up on an event older than the retry cutoff and marks a pending doc failed", async () => {
    mockStored = { ...SUBMISSION, emailStatus: "pending" };
    await run(SUBMISSION, new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString());
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockStored).toMatchObject({ emailStatus: "failed" });
    expect(logger.error).toHaveBeenCalledWith(
      "contact_email.stale_event",
      expect.objectContaining({ contactId: "contact-1" }),
    );
  });

  it("leaves a doc already sent alone when a stale redelivery arrives", async () => {
    mockStored = { ...SUBMISSION, emailStatus: "sent" };
    await run(SUBMISSION, new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString());
    expect(mockContactUpdate).not.toHaveBeenCalled();
  });

  it("never puts a list of addresses in reply-to, which SendGrid would refuse until stale", async () => {
    mockStored = { ...SUBMISSION, email: "a@b.co,x@y.co" };
    await run();
    expect(mockSendEmail.mock.calls[0][0]).not.toHaveProperty("replyTo");
    expect(mockStored).toMatchObject({ emailStatus: "sent" });
  });

  it("does nothing when the event has no data or the doc is gone", async () => {
    await (sendContactEmail as unknown as (e: unknown) => Promise<void>)({
      data: undefined,
      params: { contactId: "contact-1" },
      time: new Date().toISOString(),
    });
    mockStored = undefined;
    await run();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockContactUpdate).not.toHaveBeenCalled();
  });

  it("never logs the message, the name or the sender's address", async () => {
    mockSendEmail.mockResolvedValueOnce(false);
    await run().catch(() => undefined);
    mockStored = { ...SUBMISSION, message: " " };
    await run();
    mockStored = { ...SUBMISSION };
    mockRateLimit.mockRejectedValueOnce(new HttpsError("resource-exhausted", "slow down"));
    await run().catch(() => undefined);
    await run();
    mockStored = { ...SUBMISSION };
    await run(SUBMISSION, new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString());
    const logged = JSON.stringify((logger as any).info.mock.calls)
      + JSON.stringify((logger as any).warn.mock.calls)
      + JSON.stringify((logger as any).error.mock.calls);
    expect(logged).not.toContain("private message");
    expect(logged).not.toContain("Jane");
    expect(logged).not.toContain("jane@example.com");
  });
});
