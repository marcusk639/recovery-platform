// src/__tests__/callable/compliance.audit.test.ts
//
// The court export leaves a server-only audit record of each disclosure
// (complianceExports: who, which house and residents, when, format, window,
// counts; ids and counts only), and says how many of this house's records it
// left out and why, without naming another resident or revealing anything
// about another house (not even that it holds records on this resident).

let mockFailAuditWrite = false;
jest.mock("firebase-admin", () => {
  const { memDb, fieldValue } = require("../helpers/memFirestore");
  // Reads still work (the exporter's tier); the record's batch write fails.
  const failing = {
    ...memDb,
    batch: () => ({
      set: () => undefined,
      commit: async () => {
        throw new Error("unavailable");
      },
    }),
  };
  return {
    firestore: Object.assign(() => (mockFailAuditWrite ? failing : memDb), {
      FieldValue: fieldValue,
    }),
    // Live claims for the exporter's tier (util/houseRoles houseTierOf).
    auth: () => ({ getUser: async (uid: string) => ({ uid, customClaims: { superAdmin: { "house-1": uid === "op-1" } } }) }),
  };
});
// The audit writer takes FieldValue from firebase-admin/firestore (it is
// undefined on the functions emulator's admin.firestore).
jest.mock("firebase-admin/firestore", () => ({
  FieldValue: require("../helpers/memFirestore").fieldValue,
}));
// A since-demoted admin: the live claims no longer hold the house.
jest.mock("firebase-admin/auth", () => ({
  getAuth: () => ({ getUser: async () => ({ customClaims: {} }) }),
}));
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
// Records the text the PDF renderer writes (pdfkit's streams are compressed).
const mockPdfText: string[] = [];
jest.mock("pdfkit", () => {
  class FakePdf {
    private handlers: Record<string, (arg?: unknown) => void> = {};
    on(event: string, fn: (arg?: unknown) => void) {
      this.handlers[event] = fn;
      return this;
    }
    font() { return this; }
    fontSize() { return this; }
    moveDown() { return this; }
    addPage() { return this; }
    text(t: string) {
      mockPdfText.push(t);
      return this;
    }
    end() {
      this.handlers.data?.(Buffer.from("%PDF-fake"));
      this.handlers.end?.();
    }
  }
  return { __esModule: true, default: FakePdf };
});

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
  getDisputeDecisions: async () => [],
}));

import { mem } from "../helpers/memFirestore";
import { complianceExport } from "../../callable/compliance";

const BASIS = { recipient: "County Drug Court", purpose: "Monthly compliance report" };
const call = (data: object, uid = "op-1") =>
  (complianceExport as unknown as Function)({ data: { ...BASIS, ...data }, auth: { uid } });
const audits = () => mem.paths("complianceExports/").map((p) => mem.get(p)!);

const JANE = {
  id: "g1",
  firstName: "Jane",
  lastName: "Doe",
  legalStatus: "probation",
  phase: 2,
  houseId: "house-1",
  userId: "jane-uid",
};
const meeting = (name: string, extra: Record<string, unknown> = {}) => ({
  id: name,
  timestamp: "2026-06-02T16:00:00.000Z",
  houseId: "house-1",
  loggedBy: "jane-uid",
  status: "active",
  data: { meetingName: name, meetingType: "AA", duration: 60 },
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  mem.reset();
  mem.seed("house-roles/house-1_op-1", { houseId: "house-1", tier: "owner", primary: true });
  mockFailAuditWrite = false;
  mockPdfText.length = 0;
  mockGetHouse.mockResolvedValue({ houseType: "traditional", superAdminId: "op-1" });
  mockGetUser.mockResolvedValue({
    subscriptionMetadata: { houseType: "traditional", tier: "professional" },
  });
  mockGetGuest.mockResolvedValue(JANE);
  mockGetGuestsForHouse.mockResolvedValue([JANE, { id: "g2", displayName: "Bob", houseId: "house-1" }]);
  mockGetDrugTestsForGuest.mockImplementation(async (rid: string) =>
    rid === "g1"
      ? [
          { houseId: "house-1", testDate: "2026-06-10", result: "negative", testType: "urine" },
          { houseId: "house-2", testDate: "2026-06-11", result: "positive", testType: "urine", observerName: "Other Staff" },
          { houseId: "house-1", result: "positive", testType: "saliva" },
          { houseId: "house-2", testDate: "2025-01-11", result: "positive", testType: "urine" },
        ]
      : [],
  );
  mockGetMeetingActivitiesForGuest.mockImplementation(async (rid: string) =>
    rid === "g1"
      ? [
          meeting("Morning AA"),
          meeting("Elsewhere NA", { houseId: "house-2" }),
          meeting("Demoted Log", { loggedBy: "ex-admin" }),
          meeting("Old Demoted Log", { loggedBy: "ex-admin", timestamp: "2025-01-02T16:00:00.000Z" }),
          meeting("No Date", { timestamp: undefined, loggedAt: undefined }),
        ]
      : [],
  );
});

describe("complianceExport — audit record of each export", () => {
  it("records who exported which resident, when, how and how much (ids and counts only)", async () => {
    const result = await call({
      houseId: "house-1",
      residentId: "g1",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      format: "csv",
    });

    expect(result.available).toBe(true);
    expect(audits()).toEqual([
      {
        houseId: "house-1",
        residentId: "g1",
        guestIds: ["g1"],
        callerUid: "op-1",
        callerRole: "owner",
        recipient: "County Drug Court",
        purpose: "Monthly compliance report",
        format: "csv",
        startDate: "2026-06-01",
        endDate: "2026-06-30",
        counts: { residents: 1, drugTests: 1, meetings: 1 },
        excluded: { drugTests: 1, meetings: 2 },
        createdAt: expect.any(String),
      },
    ]);
    // No names, health data or record content in the audit record.
    const stored = JSON.stringify(audits());
    for (const s of ["Jane", "Doe", "probation", "negative", "positive", "urine", "Morning AA"]) {
      expect(stored).not.toContain(s);
    }
  });

  it("records every exported resident of a whole-house export, with no window", async () => {
    await call({ houseId: "house-1", format: "pdf" });
    expect(audits()).toEqual([
      expect.objectContaining({
        residentId: null,
        guestIds: ["g1", "g2"],
        format: "pdf",
        startDate: null,
        endDate: null,
      }),
    ]);
  });

  it("refuses the export when its audit record cannot be written", async () => {
    mockFailAuditWrite = true;
    await expect(call({ houseId: "house-1", residentId: "g1" })).rejects.toMatchObject({
      code: "internal",
    });
  });

  it("records nothing when nothing is disclosed", async () => {
    await expect(call({ houseId: "house-1" }, "not-the-owner")).rejects.toMatchObject({
      code: "permission-denied",
    });
    mockGetUser.mockResolvedValue({
      subscriptionMetadata: { houseType: "traditional", tier: "starter" },
    });
    await expect(call({ houseId: "house-1" })).resolves.toMatchObject({
      status: "upgrade_required",
    });
    expect(audits()).toEqual([]);
  });
});

describe("complianceExport — records left out are stated, not silently dropped", () => {
  it("states per resident how many of this house's records in the period were left out, and why, in the CSV", async () => {
    const result = await call({
      houseId: "house-1",
      residentId: "g1",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });

    expect(result.counts).toEqual({ residents: 1, drugTests: 1, meetings: 1 });
    // The out-of-period demoted log is outside the request, not an exclusion.
    expect(result.excluded).toEqual({ drugTests: 1, meetings: 2 });
    expect(result.csv).toContain("Not included,1 drug test with no test date");
    expect(result.csv).toContain(
      "Not included,1 meeting not logged by the resident or current house staff; 1 meeting with no date",
    );
    // The same fixed scope line whatever another house holds.
    expect(result.csv.split("\n")[0]).toBe("Scope,Only records made by this house are included");
    // Nothing of the left-out records, and nothing about the other house.
    for (const s of ["positive", "saliva", "Other Staff", "house-2", "another house", "Elsewhere NA", "Demoted Log", "ex-admin"]) {
      expect(result.csv).not.toContain(s);
    }
  });

  it("an export reads the same whether or not another house holds records on the resident", async () => {
    const before = await call({ houseId: "house-1", residentId: "g1" });
    mockGetDrugTestsForGuest.mockImplementation(async () => [
      { houseId: "house-1", testDate: "2026-06-10", result: "negative", testType: "urine" },
      { houseId: "house-1", result: "positive", testType: "saliva" },
    ]);
    mockGetMeetingActivitiesForGuest.mockImplementation(async () => [
      meeting("Morning AA"),
      meeting("Demoted Log", { loggedBy: "ex-admin" }),
      meeting("Old Demoted Log", { loggedBy: "ex-admin", timestamp: "2025-01-02T16:00:00.000Z" }),
      meeting("No Date", { timestamp: undefined, loggedAt: undefined }),
    ]);
    const after = await call({ houseId: "house-1", residentId: "g1" });
    expect(after.csv).toBe(before.csv);
    expect(after.excluded).toEqual(before.excluded);
  });

  it("states it in the PDF too", async () => {
    await call({ houseId: "house-1", residentId: "g1", format: "pdf" });
    expect(mockPdfText).toContain("Only records made by this house are included.");
    expect(mockPdfText).toContain("Not included: 1 drug test with no test date");
    expect(mockPdfText).toContain(
      "Not included: 2 meetings not logged by the resident or current house staff; 1 meeting with no date",
    );
    expect(mockPdfText.join("\n")).not.toMatch(/positive|saliva|Other Staff|house-2|another house|Elsewhere NA|Demoted Log/);
  });

  it("adds nothing when nothing was left out, and out-of-period records are not exclusions", async () => {
    mockGetDrugTestsForGuest.mockResolvedValue([
      { houseId: "house-1", testDate: "2026-06-10", result: "negative", testType: "urine" },
      { houseId: "house-1", testDate: "2026-05-10", result: "negative", testType: "urine" },
    ]);
    mockGetMeetingActivitiesForGuest.mockResolvedValue([meeting("Morning AA")]);

    const result = await call({
      houseId: "house-1",
      residentId: "g1",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });

    expect(result.counts).toMatchObject({ drugTests: 1, meetings: 1 });
    expect(result.excluded).toEqual({ drugTests: 0, meetings: 0 });
    expect(result.csv).not.toContain("Not included");
  });
});
