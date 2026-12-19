// src/__tests__/callable/compliance.disputes.test.ts
//
// Owner decision: the court export lists EVERY logged meeting (deleted ones
// excepted) with a Dispute column; totals and Verified follow the counting
// rule, so an approved dispute is listed but not counted. Only the resident's
// own records (same trust rule as the summaries), dated in the house's zone.
// Also: real activity docs hold Firestore Timestamps.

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
const mockGetDisputeDecisions = jest.fn(async (_id: string): Promise<Record<string, unknown>[]> => []);

jest.mock("../../api/firestore", () => ({
  getHouse: mockGetHouse,
  getUser: mockGetUser,
  getGuest: mockGetGuest,
  getGuestsForHouse: mockGetGuestsForHouse,
  getDrugTestsForGuest: mockGetDrugTestsForGuest,
  getMeetingActivitiesForGuest: mockGetMeetingActivitiesForGuest,
  getDisputeDecisions: mockGetDisputeDecisions,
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

const ts = (iso: string) => ({ toDate: () => new Date(iso) });
const meeting = (name: string, extra: Record<string, unknown> = {}) => ({
  id: name,
  timestamp: "2026-06-02T16:00:00.000Z",
  verified: true,
  status: "active",
  houseId: "house-1",
  loggedBy: "resident-uid",
  data: { meetingName: name, meetingType: "AA", duration: 60 },
  ...extra,
});
/** The CSV row for a meeting name, split into cells. */
const rowFor = (csv: string, name: string) =>
  csv.split("\n").find((l) => l.includes(name))?.split(",");

beforeEach(() => {
  mockGetHouse.mockResolvedValue({ ...baseHouse, timezone: "America/Chicago" });
  mockGetUser.mockResolvedValue(userWithTier("traditional", "professional"));
  mockGetGuestsForHouse.mockResolvedValue([
    { id: "g1", firstName: "Jane", houseId: "house-1", userId: "resident-uid" },
  ]);
  mockGetDrugTestsForGuest.mockResolvedValue([]);
});

describe("complianceExport — dispute outcomes", () => {
  it("lists every logged meeting with an unambiguous Dispute column; deleted ones are withdrawn", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("Counted"),
      meeting("Pending", { status: "disputed" }),
      meeting("Rejected", { status: "resolved", disputed: "rejected", incomplete: false }),
      meeting("Approved", { status: "resolved", disputed: "successful", incomplete: true }),
      meeting("Deleted", { status: "deleted" }),
      meeting("LegacyKept", { status: "resolved" }),
    ]);

    const result = await call({ houseId: "house-1" });

    expect(result.csv).toContain("Date,Meeting,Type,Duration,Verified,Dispute");
    expect(rowFor(result.csv, "Counted")?.slice(4, 6)).toEqual(["true", "None"]);
    expect(rowFor(result.csv, "Pending")?.slice(4, 6)).toEqual(["true", "Pending - counted until decided"]);
    expect(rowFor(result.csv, "Rejected")?.slice(4, 6)).toEqual(["true", "Rejected - counted"]);
    expect(rowFor(result.csv, "LegacyKept")?.slice(4, 6)).toEqual(["true", "Rejected (kept) - counted"]);
    expect(result.csv).not.toContain("Deleted");
  });

  it("an approved dispute is listed but not counted, and never shown as verified", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("Counted"),
      meeting("Approved", { status: "resolved", disputed: "successful", incomplete: true, verified: true }),
    ]);

    const result = await call({ houseId: "house-1" });

    expect(rowFor(result.csv, "Approved")?.slice(4, 6)).toEqual(["false", "Successfully disputed - residents report not completed (not counted)"]);
    expect(result.counts.meetings).toBe(1);
  });

  it("handles Firestore Timestamp dates (what activity docs actually store)", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("TimestampMeeting", { timestamp: ts("2026-06-02T16:00:00.000Z"), loggedAt: ts("2026-06-02T16:00:05.000Z") }),
      meeting("OutOfWindow", { timestamp: ts("2026-08-02T16:00:00.000Z") }),
    ]);

    const result = await call({ houseId: "house-1", startDate: "2026-06-01", endDate: "2026-06-30" });

    expect(result.counts.meetings).toBe(1);
    expect(rowFor(result.csv, "TimestampMeeting")?.[0]).toBe("2026-06-02");
    expect(result.csv).not.toContain("OutOfWindow");
  });

  it("applies the same rule to the PDF export", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("Counted"),
      meeting("Approved", { status: "resolved", incomplete: true }),
    ]);
    const result = await call({ houseId: "house-1", format: "pdf" });
    expect(result.counts.meetings).toBe(1);
  });
});

describe("complianceExport — legacy upheld disputes", () => {
  it("lists a dispute upheld the old way (deleted with disputeResolvedAt); plain deletions stay out", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("LegacyUpheld", {
        status: "deleted",
        disputeResolvedAt: ts("2026-06-03T10:00:00.000Z"),
        loggedAt: ts("2026-06-03T10:00:00.000Z"),
        verified: true,
      }),
      meeting("PlainDeleted", { status: "deleted" }),
      meeting("Counted"),
    ]);

    const result = await call({ houseId: "house-1" });

    expect(rowFor(result.csv, "LegacyUpheld")?.slice(4, 6)).toEqual([
      "false",
      "Successfully disputed (before approve/reject) - residents report not completed (not counted)",
    ]);
    expect(result.csv).not.toContain("PlainDeleted");
    expect(result.counts.meetings).toBe(1);
  });
});

describe("complianceExport — a later deletion is never labelled an upheld dispute", () => {
  const resolvedAt = ts("2026-06-03T10:00:00.000Z");
  const deletedLater = ts("2026-06-05T09:00:00.000Z");
  it.each([
    ["rejected then deleted", { disputed: "rejected", incomplete: false }],
    ["approved then deleted", { disputed: "successful", incomplete: true }],
    ["kept the old way then deleted", {}],
  ])("%s: left out (a withdrawal), never labelled a legacy successful dispute", async (_label, fields) => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("Withdrawn", {
        ...fields,
        status: "deleted",
        disputeResolvedAt: resolvedAt,
        loggedAt: deletedLater,
      }),
      meeting("Counted"),
    ]);

    const result = await call({ houseId: "house-1" });

    expect(result.csv).not.toContain("Withdrawn");
    expect(result.csv).not.toContain("before approve/reject");
  });
});

describe("complianceExport — house time zone", () => {
  it("dates a meeting by the house-local date, not the UTC date", async () => {
    // 21:30 Monday in Chicago is already Tuesday in UTC.
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("EveningMeeting", { timestamp: ts("2026-06-02T02:30:00.000Z") }),
    ]);
    const result = await call({ houseId: "house-1" });
    expect(rowFor(result.csv, "EveningMeeting")?.[0]).toBe("2026-06-01");
  });

  it("filters the date window by the house-local date", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("LastEveningOfMay", { timestamp: ts("2026-06-01T02:30:00.000Z") }), // May 31 local
    ]);
    const inJune = await call({ houseId: "house-1", startDate: "2026-06-01", endDate: "2026-06-30" });
    expect(inJune.csv).not.toContain("LastEveningOfMay");
    const inMay = await call({ houseId: "house-1", startDate: "2026-05-01", endDate: "2026-05-31" });
    expect(inMay.csv).toContain("LastEveningOfMay");
  });

  it("falls back to the default zone when the house has none", async () => {
    mockGetHouse.mockResolvedValue({ ...baseHouse });
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("NoZone", { timestamp: ts("2026-06-02T02:30:00.000Z") }), // 22:30 Jun 1 in New York
    ]);
    const result = await call({ houseId: "house-1" });
    expect(rowFor(result.csv, "NoZone")?.[0]).toBe("2026-06-01");
  });
});

describe("complianceExport — undone decisions (REOPEN)", () => {
  it("a reopened dispute is pending and counted; Dispute History comes from the decision log", async () => {
    const reopenedAt = ts("2026-06-03T15:00:00.000Z");
    // The server's decision log (trusted), not the activity's own fields.
    mockGetDisputeDecisions.mockImplementation(async (id: string) =>
      id === "NeverReopened"
        ? [{ event: "rejected" }]
        : [{ event: "approved" }, { event: "reopened", previousOutcome: "approved", at: reopenedAt }],
    );
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("Reopened", { status: "disputed", reopenedBy: "mgr", reopenedAt, disputed: null, incomplete: null }),
      meeting("ReDecided", { status: "resolved", disputed: "successful", incomplete: true, reopenedBy: "mgr", reopenedAt }),
      meeting("NeverReopened", { status: "resolved", disputed: "rejected", incomplete: false }),
    ]);

    const result = await call({ houseId: "house-1" });

    expect(result.csv).toContain("Date,Meeting,Type,Duration,Verified,Dispute,Dispute History");
    const note = "Earlier decision undone (approved); last on 2026-06-03; the dispute was reopened";
    expect(rowFor(result.csv, "Reopened")?.slice(5)).toEqual(["Pending - counted until decided", note]);
    expect(rowFor(result.csv, "ReDecided")?.slice(4)).toEqual([
      "false",
      "Successfully disputed - residents report not completed (not counted)",
      note,
    ]);
    expect(rowFor(result.csv, "NeverReopened")?.slice(5)).toEqual(["Rejected - counted", ""]);
    expect(result.counts.meetings).toBe(2); // the reopened one and the rejected one
  });

  it("derives counted from the counting rule, never from `disputed` alone", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("SuccessfulButCounted", { status: "resolved", disputed: "successful", incomplete: false }),
    ]);
    const result = await call({ houseId: "house-1" });
    expect(rowFor(result.csv, "SuccessfulButCounted")?.slice(4, 6)).toEqual(["true", "Resolved - counted"]);
  });
});

describe("complianceExport — only the resident's own records", () => {
  it("leaves out a meeting forged by someone else, or claiming another house", async () => {
    mockGetMeetingActivitiesForGuest.mockResolvedValue([
      meeting("Own"),
      meeting("Forged", { loggedBy: "stranger-uid" }),
      meeting("OtherHouse", { houseId: "house-9" }),
    ]);
    jest.spyOn(require("../../activities/activityTrust"), "claimsHouseAdminCheck").mockReturnValue(
      async () => false,
    );

    const result = await call({ houseId: "house-1" });

    expect(result.csv).toContain("Own");
    expect(result.csv).not.toContain("Forged");
    expect(result.csv).not.toContain("OtherHouse");
    expect(result.counts.meetings).toBe(1);
  });
});
