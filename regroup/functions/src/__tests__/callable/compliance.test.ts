// src/__tests__/callable/compliance.test.ts

jest.mock("firebase-functions/v2/https", () => {
  const actual = jest.requireActual("firebase-functions/v2/https");
  return {
    ...actual,
    onCall: (_opts: any, handler?: Function) =>
      typeof _opts === "function" ? _opts : handler,
  };
});

jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
// Each export writes its audit record; compliance.audit.test.ts covers it.
// The exporter's live house tier (util/houseRoles); owners and managers export.
const mockHouseTier = jest.fn(async (_uid: string, _houseId: string) => "owner");
jest.mock("../../util/houseRoles", () => ({
  houseTierOf: (uid: string, houseId: string) => mockHouseTier(uid, houseId),
}));
jest.mock("../../callable/complianceAudit", () => ({
  recordComplianceExport: jest.fn(async () => undefined),
}));

const mockGetHouse = jest.fn();
const mockGetUser = jest.fn();
const mockGetGuest = jest.fn();
const mockGetGuestsForHouse = jest.fn();
const mockGetDrugTestsForGuest = jest.fn();
const mockGetMeetingActivitiesForGuest = jest.fn();

jest.mock("../../api/firestore", () => ({
  getHouse: mockGetHouse,
  getUser: mockGetUser,
  getGuest: mockGetGuest,
  getGuestsForHouse: mockGetGuestsForHouse,
  getDrugTestsForGuest: mockGetDrugTestsForGuest,
  getMeetingActivitiesForGuest: mockGetMeetingActivitiesForGuest,
}));

import { complianceExport } from "../../callable/compliance";
import { HttpsError } from "firebase-functions/v2/https";

const fakeAuth = { uid: "op-1" };
// Every export names its recipient and purpose (compliance.disclosure.test.ts).
const BASIS = { recipient: "County Drug Court", purpose: "Compliance report" };
const call = (data: object, auth: object | null = fakeAuth) =>
  (complianceExport as unknown as Function)({ data: { ...BASIS, ...data }, auth: auth ?? undefined });

const baseHouse = { houseType: "traditional", superAdminId: "op-1" };

const userWithTier = (houseType: string, tier: string) => ({
  subscriptionMetadata: { houseType, tier },
});

beforeEach(() => jest.clearAllMocks());

describe("complianceExport — auth guards", () => {
  it("throws unauthenticated when no auth", async () => {
    await expect(call({ houseId: "house-1" }, null)).rejects.toThrow(
      HttpsError,
    );
  });

  it("throws not-found when house does not exist", async () => {
    mockGetHouse.mockResolvedValue(undefined);
    await expect(call({ houseId: "house-1" })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("throws permission-denied when caller is neither an owner nor a manager", async () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockHouseTier.mockResolvedValueOnce("peerLeader");
    await expect(call({ houseId: "house-1" })).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("rejects invalid input (missing houseId)", async () => {
    await expect(call({})).rejects.toBeDefined();
  });
});

describe("complianceExport — tier gate (upgrade_required)", () => {
  it("returns upgrade_required for a traditional tier without the capability", async () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "starter"));
    const result = await call({ houseId: "house-1" });
    expect(result).toMatchObject({
      available: false,
      status: "upgrade_required",
      feature: "complianceExport",
      requiredTier: "Professional",
      spec: "RG-SPEC-09",
    });
  });

  it("returns upgrade_required for an oxford tier without the capability", async () => {
    mockGetHouse.mockResolvedValue({ ...baseHouse, houseType: "oxford" });
    mockGetUser.mockResolvedValue(userWithTier("oxford", "standard"));
    const result = await call({ houseId: "house-1" });
    expect(result).toMatchObject({
      status: "upgrade_required",
      requiredTier: "Plus",
    });
  });

  it("returns upgrade_required when the operator has no tier subscription", async () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue({ subscriptionMetadata: {} });
    const result = await call({ houseId: "house-1" });
    expect(result).toMatchObject({ status: "upgrade_required" });
  });

  it("returns upgrade_required (does not throw) for an unknown tier value", async () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "bogus"));
    const result = await call({ houseId: "house-1" });
    expect(result).toMatchObject({ status: "upgrade_required" });
  });
});

describe("complianceExport — entitled CSV export", () => {
  const entitledTraditional = () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "professional"));
  };

  it("returns a CSV export for an entitled traditional tier", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      {
        id: "g1",
        firstName: "Jane",
        lastName: "Doe",
        legalStatus: "probation",
        phase: 2,
        houseId: "house-1",
        userId: "resident-uid",
      },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([
      {
        houseId: "house-1",
        testDate: "2026-06-01",
        result: "negative",
        testType: "urine",
        substancesDetected: [],
        observerName: "Staff A",
        isRandom: true,
        notes: "routine",
      },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      {
        timestamp: "2026-06-02T10:00:00.000Z",
        houseId: "house-1",
        loggedBy: "resident-uid",
        verified: true,
        data: { meetingName: "Morning AA", meetingType: "AA", duration: 60 },
      },
    ]);

    const result = await call({ houseId: "house-1" });
    expect(result).toMatchObject({
      available: true,
      format: "csv",
      spec: "RG-SPEC-09",
      filename: "compliance-house-1.csv",
      counts: { residents: 1, drugTests: 1, meetings: 1 },
    });
    expect(result.csv).toContain("negative");
    expect(result.csv).toContain("Morning AA");
    expect(result.csv).toContain("Drug Tests");
    expect(result.csv).toContain("Meeting Attendance");
  });

  it("scopes to a single resident and verifies house ownership", async () => {
    entitledTraditional();
    mockGetGuest.mockResolvedValue({
      id: "g1",
      displayName: "John R.",
      houseId: "house-1",
      phase: 1,
    });
    mockGetDrugTestsForGuest.mockResolvedValue([]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1", residentId: "g1" });
    expect(result).toMatchObject({
      available: true,
      filename: "compliance-house-1-g1.csv",
      counts: { residents: 1, drugTests: 0, meetings: 0 },
    });
    expect(result.csv).toContain("John R.");
  });

  it("rejects a resident that does not belong to the house", async () => {
    entitledTraditional();
    mockGetGuest.mockResolvedValue({ id: "g1", houseId: "other-house" });
    await expect(
      call({ houseId: "house-1", residentId: "g1" }),
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("returns a CSV export for an entitled oxford tier", async () => {
    mockGetHouse.mockResolvedValue({ ...baseHouse, houseType: "oxford" });
    mockGetUser.mockResolvedValue(userWithTier("oxford", "plus"));
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Resident One", houseId: "house-1", phase: 1 },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1" });
    expect(result).toMatchObject({ available: true, format: "csv" });
  });

  it("filters out records outside the [startDate, endDate] window", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Jane", houseId: "house-1", phase: 1, userId: "resident-uid" },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([
      { houseId: "house-1", testDate: "2026-05-01", result: "positive", testType: "urine" }, // before window
      { houseId: "house-1", testDate: "2026-06-15", result: "negative", testType: "urine" }, // in window
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      {
        timestamp: "2026-07-01T10:00:00.000Z", // after window
        houseId: "house-1",
        loggedBy: "resident-uid",
        data: { meetingName: "Late Meeting" },
      },
      {
        timestamp: "2026-06-10T10:00:00.000Z", // in window
        houseId: "house-1",
        loggedBy: "resident-uid",
        data: { meetingName: "In Window Meeting" },
      },
    ]);

    const result = await call({
      houseId: "house-1",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });
    expect(result.counts).toMatchObject({ drugTests: 1, meetings: 1 });
    expect(result.csv).toContain("In Window Meeting");
    expect(result.csv).not.toContain("Late Meeting");
    expect(result.csv).not.toContain("positive");
  });

  it("windows and prints a timestamped drug test by its house-local date", async () => {
    entitledTraditional();
    mockGetHouse.mockResolvedValue({ ...baseHouse, timezone: "America/Los_Angeles" });
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Jane", houseId: "house-1", phase: 1 },
    ]);
    // The app writes testDate as new Date().toISOString(), a UTC instant.
    mockGetDrugTestsForGuest.mockResolvedValue([
      // 8pm June 30 in Los Angeles: in the June window.
      { houseId: "house-1", testDate: "2026-07-01T03:00:00.000Z", result: "negative", testType: "urine" },
      // 10pm May 31 in Los Angeles: before the window.
      { houseId: "house-1", testDate: "2026-06-01T05:00:00.000Z", result: "positive", testType: "urine" },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({
      houseId: "house-1",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });
    expect(result.counts).toMatchObject({ drugTests: 1 });
    expect(result.csv).toContain("2026-06-30,negative");
    expect(result.csv).not.toContain("positive");
    expect(result.csv).not.toContain("T03:00:00");
  });

  it("leaves out a drug test another house recorded for this resident", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Jane", houseId: "house-1", phase: 1 },
    ]);
    // The drug-tests create rule asks only that the writer administers the
    // record's houseId, so an admin of another house can write a test naming
    // this house's resident. It is not this house's record and must not reach
    // this house's court export.
    mockGetDrugTestsForGuest.mockResolvedValue([
      { houseId: "house-1", testDate: "2026-06-10", result: "negative", testType: "urine" },
      { houseId: "house-2", testDate: "2026-06-11", result: "positive", testType: "urine" },
      { testDate: "2026-06-12", result: "positive", testType: "urine" },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1" });
    expect(result.counts).toMatchObject({ drugTests: 1 });
    expect(result.csv).toContain("2026-06-10,negative");
    expect(result.csv).not.toContain("positive");
  });

  it("escapes CSV values containing commas by quoting them", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Jane", houseId: "house-1", phase: 1 },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([
      {
        houseId: "house-1",
        testDate: "2026-06-05",
        result: "negative",
        testType: "urine",
        notes: "missed, then rescheduled",
      },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1" });
    expect(result.csv).toContain('"missed, then rescheduled"');
  });

  it("defaults to csv format when format is omitted", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Jane", houseId: "house-1", phase: 1 },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1" });
    expect(result.format).toBe("csv");
    expect(typeof result.csv).toBe("string");
    expect(result.pdfBase64).toBeUndefined();
  });
});

describe("complianceExport — PHI scoping (no cross-house leak)", () => {
  const entitledTraditional = () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "professional"));
  };

  it("scopes the bulk export to the requested house and never reads a foreign resident's PHI", async () => {
    entitledTraditional();
    // The Firestore layer returns only this house's residents; the callable
    // must drive its per-resident PHI lookups exclusively from this set.
    mockGetGuestsForHouse.mockResolvedValue([
      { id: "g1", displayName: "Jane", houseId: "house-1", phase: 1 },
      { id: "g2", displayName: "Bob", houseId: "house-1", phase: 2 },
    ]);
    mockGetDrugTestsForGuest.mockImplementation(async (rid: string) =>
      rid === "g1"
        ? [{ houseId: "house-1", testDate: "2026-06-01", result: "negative", testType: "urine" }]
        : [],
    );
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1" });

    // Residents were resolved by house, not by an arbitrary caller-supplied id.
    expect(mockGetGuestsForHouse).toHaveBeenCalledWith("house-1");
    expect(mockGetGuest).not.toHaveBeenCalled();

    // PHI lookups happened only for residents of house-1.
    const queriedIds = mockGetDrugTestsForGuest.mock.calls.map(
      (c: unknown[]) => c[0],
    );
    expect(new Set(queriedIds)).toEqual(new Set(["g1", "g2"]));
    expect(
      mockGetMeetingActivitiesForGuest.mock.calls.map((c: unknown[]) => c[0]),
    ).toEqual(expect.arrayContaining(["g1", "g2"]));
    expect(result.counts).toMatchObject({ residents: 2 });
  });

  it("does not fall back to a foreign resident id when a record lacks its own id", async () => {
    entitledTraditional();
    // A malformed house resident with no `id`. The legacy `?? residentId` path
    // must not leak: with no residentId in a bulk call, the query key is "",
    // which matches no foreign PHI rather than another house's resident.
    mockGetGuestsForHouse.mockResolvedValue([
      { displayName: "No Id", houseId: "house-1", phase: 1 },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    await call({ houseId: "house-1" });

    const queriedIds = mockGetDrugTestsForGuest.mock.calls.map(
      (c: unknown[]) => c[0],
    );
    expect(queriedIds).toEqual([""]);
  });
});

describe("complianceExport — CSV formula injection", () => {
  const entitledTraditional = () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "professional"));
  };

  it("neutralizes leading formula characters in resident-controlled fields", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      {
        id: "g1",
        displayName: "=cmd|'/c calc'!A1",
        houseId: "house-1",
        phase: 1,
      },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([
      {
        houseId: "house-1",
        testDate: "2026-06-05",
        result: "negative",
        testType: "urine",
        notes: "@SUM(A1:A9)",
      },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([]);

    const result = await call({ houseId: "house-1" });

    // Dangerous cells are prefixed with a single quote and must never appear
    // as a raw formula at a cell boundary (start-of-line or after a comma).
    expect(result.csv).not.toMatch(/(^|,)=cmd/m);
    expect(result.csv).not.toMatch(/(^|,)@SUM/m);
    expect(result.csv).toContain("'=cmd");
    expect(result.csv).toContain("'@SUM");
  });
});

describe("complianceExport — entitled PDF export", () => {
  const entitledTraditional = () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "professional"));
  };

  it("returns a PDF export with valid %PDF bytes and correct counts", async () => {
    entitledTraditional();
    mockGetGuestsForHouse.mockResolvedValue([
      {
        id: "g1",
        firstName: "Jane",
        lastName: "Doe",
        legalStatus: "probation",
        phase: 2,
        houseId: "house-1",
        userId: "resident-uid",
      },
    ]);
    mockGetDrugTestsForGuest.mockResolvedValue([
      {
        houseId: "house-1",
        testDate: "2026-06-01",
        result: "negative",
        testType: "urine",
        substancesDetected: [],
        observerName: "Staff A",
        isRandom: true,
        notes: "routine",
      },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      {
        timestamp: "2026-06-02T10:00:00.000Z",
        houseId: "house-1",
        loggedBy: "resident-uid",
        verified: true,
        data: { meetingName: "Morning AA", meetingType: "AA", duration: 60 },
      },
    ]);

    const result = await call({ houseId: "house-1", format: "pdf" });
    expect(result).toMatchObject({
      available: true,
      format: "pdf",
      spec: "RG-SPEC-09",
      filename: "compliance-house-1.pdf",
      counts: { residents: 1, drugTests: 1, meetings: 1 },
    });
    expect(typeof result.pdfBase64).toBe("string");
    expect(result.pdfBase64.length).toBeGreaterThan(0);
    // Base64 of "%PDF" begins with "JVBER".
    expect(result.pdfBase64.startsWith("JVBER")).toBe(true);
    // Decoded bytes start with the %PDF magic.
    expect(
      Buffer.from(result.pdfBase64, "base64")
        .toString("latin1")
        .startsWith("%PDF"),
    ).toBe(true);
    expect(result.csv).toBeUndefined();
  });

  it("still returns upgrade_required for a non-entitled tier on pdf format", async () => {
    mockGetHouse.mockResolvedValue(baseHouse);
    mockGetUser.mockResolvedValue(userWithTier("traditional", "starter"));
    const result = await call({ houseId: "house-1", format: "pdf" });
    expect(result).toMatchObject({
      available: false,
      status: "upgrade_required",
      feature: "complianceExport",
    });
    expect(result.pdfBase64).toBeUndefined();
  });
});
