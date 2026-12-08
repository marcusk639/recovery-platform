import { isExpectedFailure, logger } from "../logger";

// The web app has no error reporting service, so the logger only writes to
// the browser console. Production prints the static context and an error
// code, never details (a user's own data still does not belong in logs).

const withCode = (code) => Object.assign(new Error("x"), { code });

describe("isExpectedFailure", () => {
  it.each([
    "functions/not-found",
    "functions/invalid-argument",
    "functions/permission-denied",
    "functions/unavailable",
    "permission-denied",
    "auth/invalid-action-code",
    "auth/expired-action-code",
    "auth/network-request-failed",
  ])("treats %s as expected", (code) => {
    expect(isExpectedFailure(withCode(code))).toBe(true);
  });

  it.each(["functions/internal", "internal", "auth/internal-error"])(
    "treats %s as a real failure",
    (code) => {
      expect(isExpectedFailure(withCode(code))).toBe(false);
    },
  );

  it("treats errors without a code, and non-errors, as real failures", () => {
    expect(isExpectedFailure(new Error("boom"))).toBe(false);
    expect(isExpectedFailure(undefined)).toBe(false);
  });
});

describe("logger", () => {
  const originalEnv = process.env.NODE_ENV;
  let error;
  let warn;
  let log;

  beforeEach(() => {
    error = jest.spyOn(console, "error").mockImplementation(() => {});
    warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    log = jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.restoreAllMocks();
  });

  describe("in development", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("prints errors with their detail", () => {
      const err = new Error("boom");
      logger.error("Loading groups", err);
      expect(error).toHaveBeenCalledWith("Loading groups", err);
    });

    it("prints an expected failure as a warning", () => {
      const err = withCode("functions/not-found");
      logger.error("Loading groups", err);
      expect(warn).toHaveBeenCalledWith("Loading groups", err);
      expect(error).not.toHaveBeenCalled();
    });

    it("prints debug output", () => {
      // Our logger's debug, not Testing Library's screen.debug.
      // eslint-disable-next-line testing-library/no-debugging-utils
      logger.debug("Payment succeeded", { id: "pi_1" });
      expect(log).toHaveBeenCalledWith("Payment succeeded", { id: "pi_1" });
    });
  });

  describe("in production", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it("prints the context and a machine code only", () => {
      const err = Object.assign(new Error("jane@x.com not found"), {
        code: "functions/internal",
      });
      logger.error("Loading groups", err);
      expect(error).toHaveBeenCalledWith("Loading groups (functions/internal)");
      expect(JSON.stringify(error.mock.calls)).not.toContain("jane");
    });

    it("drops warning details and debug output", () => {
      logger.warn("Retrying", { email: "a@b.co" });
      // eslint-disable-next-line testing-library/no-debugging-utils
      logger.debug("Payment succeeded", { id: "pi_1" });
      expect(warn).toHaveBeenCalledWith("Retrying");
      expect(log).not.toHaveBeenCalled();
    });
  });
});
