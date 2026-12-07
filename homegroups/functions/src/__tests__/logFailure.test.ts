/**
 * logFailure logs a caught error at the right level: client errors the
 * callable expects (bad input, not found, no permission, card declined) as
 * warnings, everything else as errors, so Error Reporting shows real bugs.
 */

const mockWarn = jest.fn();
const mockError = jest.fn();
jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  warn: (...args: unknown[]) => mockWarn(...args),
  error: (...args: unknown[]) => mockError(...args),
}));

jest.mock("firebase-functions/v2/https", () => ({
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = "HttpsError";
    }
  },
}));

import { HttpsError } from "firebase-functions/v2/https";
import { isExpectedFailure, logFailure } from "../utils/logFailure";

const https = (code: string) =>
  new HttpsError(code as ConstructorParameters<typeof HttpsError>[0], "x");

describe("isExpectedFailure", () => {
  it.each([
    "invalid-argument",
    "not-found",
    "already-exists",
    "permission-denied",
    "unauthenticated",
    "resource-exhausted",
  ])("treats HttpsError %s as expected", (code) => {
    expect(isExpectedFailure(https(code))).toBe(true);
  });

  it.each(["internal", "failed-precondition", "unavailable", "data-loss"])(
    "treats HttpsError %s as a real failure",
    (code) => {
      expect(isExpectedFailure(https(code))).toBe(false);
    },
  );

  it("treats a declined card as expected", () => {
    const declined = Object.assign(new Error("Your card was declined."), {
      type: "StripeCardError",
    });
    expect(isExpectedFailure(declined)).toBe(true);
  });

  it("treats other errors and non-errors as real failures", () => {
    expect(isExpectedFailure(new Error("boom"))).toBe(false);
    expect(
      isExpectedFailure(
        Object.assign(new Error("x"), { type: "StripeAPIError" }),
      ),
    ).toBe(false);
    expect(isExpectedFailure(undefined)).toBe(false);
    expect(isExpectedFailure("not-found")).toBe(false);
  });
});

describe("logFailure", () => {
  beforeEach(() => jest.clearAllMocks());

  it("logs an expected client error as a warning with every argument", () => {
    const err = https("not-found");
    logFailure("Error in getGroup:", err, { groupId: "g1" });
    expect(mockWarn).toHaveBeenCalledWith("Error in getGroup:", err, {
      groupId: "g1",
    });
    expect(mockError).not.toHaveBeenCalled();
  });

  it("logs anything else as an error with every argument", () => {
    const err = new Error("boom");
    logFailure("Error in getGroup:", err);
    expect(mockError).toHaveBeenCalledWith("Error in getGroup:", err);
    expect(mockWarn).not.toHaveBeenCalled();
  });
});
