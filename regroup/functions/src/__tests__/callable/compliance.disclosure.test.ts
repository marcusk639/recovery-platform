// src/__tests__/callable/compliance.disclosure.test.ts
//
// Owner decisions (2026-12-08): every court export names its recipient and
// purpose (required, stored on the complianceExports record and printed), and
// carries the 42 CFR §2.32 Statement 1 redisclosure notice. The record keeps
// the exporter's role (live house tier), never a name.

jest.mock("firebase-admin", () => {
  const { memDb, fieldValue } = require("../helpers/memFirestore");
  return {
    firestore: Object.assign(() => memDb, { FieldValue: fieldValue }),
    auth: () => ({ getUser: async (uid: string) => ({ uid, customClaims: {} }) }),
  };
});
jest.mock("firebase-functions/v2/https", () => ({
  ...jest.requireActual("firebase-functions/v2/https"),
  onCall: (_opts: any, handler?: Function) => (typeof _opts === "function" ? _opts : handler),
}));
jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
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
jest.mock("../../api/firestore", () => ({
  getHouse: async () => ({ houseType: "traditional", superAdminId: "op-1" }),
  getUser: async () => ({ subscriptionMetadata: { houseType: "traditional", tier: "professional" } }),
  getGuest: async () => ({ id: "g1", displayName: "Jane", houseId: "house-1" }),
  getGuestsForHouse: async () => [],
  getDrugTestsForGuest: async () => [],
  getMeetingActivitiesForGuest: async () => [],
  getDisputeDecisions: async () => [],
}));

import { mem } from "../helpers/memFirestore";
import { complianceExport } from "../../callable/compliance";

const call = (data: object) =>
  (complianceExport as unknown as Function)({ data, auth: { uid: "op-1" } });
const audits = () => mem.paths("complianceExports/").map((p) => mem.get(p)!);
const EXPORT = {
  houseId: "house-1",
  residentId: "g1",
  recipient: "County Drug Court",
  purpose: "Monthly compliance report",
};

// 42 CFR 2.32(a)(1), Statement 1, as amended by 89 FR 12626 (Feb. 16, 2024).
const STATEMENT_1_OPENING =
  "This record which has been disclosed to you is protected by Federal confidentiality rules (42 CFR part 2).";
const STATEMENT_1_CLOSING =
  "A general authorization for the release of medical or other information is NOT sufficient to meet the required elements of written consent to further use or redisclose the record (see 42 CFR 2.31).";

beforeEach(() => {
  mem.reset();
  mockPdfText.length = 0;
  mem.seed("house-roles/house-1_op-1", { houseId: "house-1", tier: "owner", primary: true });
});

describe("complianceExport: recipient and purpose", () => {
  it.each([
    ["no recipient", { recipient: undefined }],
    ["no purpose", { purpose: undefined }],
    ["a blank recipient", { recipient: "   " }],
    ["a blank purpose", { purpose: "" }],
    ["an over-long recipient", { recipient: "x".repeat(201) }],
    ["an over-long purpose", { purpose: "x".repeat(501) }],
  ])("refuses an export with %s, and records nothing", async (_label, change) => {
    await expect(call({ ...EXPORT, ...change })).rejects.toMatchObject({ code: "invalid-argument" });
    expect(audits()).toEqual([]);
  });

  it("stores them, with the exporter's live house tier (a role, not a name)", async () => {
    await call({ ...EXPORT, recipient: "  County Drug Court  " });
    expect(audits()).toEqual([
      expect.objectContaining({
        callerUid: "op-1",
        callerRole: "owner",
        recipient: "County Drug Court",
        purpose: "Monthly compliance report",
      }),
    ]);
  });

  it("refuses an exporter with no live tier, and records nothing", async () => {
    mem.reset(); // no primary-owner record and no claims: no tier
    await expect(call(EXPORT)).rejects.toMatchObject({ code: "permission-denied" });
    expect(audits()).toEqual([]);
  });
});

describe("complianceExport: printed disclosure header", () => {
  it("prints the recipient, the purpose and the Part 2 notice in the CSV", async () => {
    const { csv } = await call({ ...EXPORT, recipient: "=HYPERLINK(\"x\")" });
    const lines = csv.split("\n");
    expect(lines[0]).toBe("Scope,Only records made by this house are included");
    expect(csv).toContain('Recipient,"\'=HYPERLINK(""x"")"');
    expect(csv).toContain("Purpose,Monthly compliance report");
    expect(csv).toContain(STATEMENT_1_OPENING);
    expect(csv).toContain(STATEMENT_1_CLOSING);
  });

  it("prints them in the PDF", async () => {
    await call({ ...EXPORT, format: "pdf" });
    const text = mockPdfText.join("\n");
    expect(text).toContain("Recipient: County Drug Court");
    expect(text).toContain("Purpose: Monthly compliance report");
    expect(text).toContain(STATEMENT_1_OPENING);
    expect(text).toContain(STATEMENT_1_CLOSING);
  });
});
