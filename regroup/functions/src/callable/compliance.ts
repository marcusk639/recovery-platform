import { onCall, HttpsError } from "../util/sentry/https";
import { logger } from "firebase-functions";
import { z } from "zod";
import { HouseType, TierKey } from "../config";
import {
  getHouse,
  getUser,
  getGuest,
  getGuestsForHouse,
  getDrugTestsForGuest,
  getMeetingActivitiesForGuest,
  getDisputeDecisions,
} from "../api/firestore";
import { tierAllows } from "../util/tierPricing";
import { localDateString, resolveTimeZone, toInstant } from "../activities/weekSummaryMath";
import { claimsHouseAdminCheck, HouseAdminCheck } from "../activities/activityTrust";
import { meetingExportFor } from "./complianceMeetings";
import {
  DrugTest,
  DrugTestExclusions,
  ExportData,
  ResidentExport,
  ResidentRecord,
  renderCsv,
  renderPdf,
} from "./complianceRender";
import { recordComplianceExport } from "./complianceAudit";
import { houseTierOf } from "../util/houseRoles";
import { parseInput } from "../validation";

const complianceExportSchema = z.object({
  houseId: z.string().min(1),
  residentId: z.string().optional(),
  // YYYY-MM-DD only; compared lexicographically (ISO sorts chronologically).
  // A loose string would let a malformed bound silently over/under-include
  // records in a court-facing export, so require the calendar-date shape.
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  // Output format. Defaults to "csv" when omitted (handled in code).
  format: z.enum(["csv", "pdf"]).optional(),
  // Who the export is for and why (owner decision 2026-12-08): required,
  // stored on the audit record and printed with the Part 2 notice.
  recipient: z.string().trim().min(1).max(200),
  purpose: z.string().trim().min(1).max(500),
});

// Returns the date portion (YYYY-MM-DD) of an ISO string, for window compare.
function datePart(iso?: string): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

// A drug test's calendar date in the house's zone. The app writes testDate as
// a UTC instant (toISOString), so its first 10 chars are the UTC day, which
// can be the next or previous house-local day; meetings use the local day
// too. A date-only value is already a calendar date and is kept as it is, and
// a missing one stays missing (the window check drops it, as before).
function testLocalDate(testDate: string | undefined, timeZone: string): string | undefined {
  if (!testDate || /^\d{4}-\d{2}-\d{2}$/.test(testDate)) return testDate;
  const at = toInstant(testDate);
  return at ? localDateString(at, timeZone) : testDate;
}

// Inclusive [startDate, endDate] window check on a date (ISO/date string).
// Empty bounds are treated as open-ended.
function inWindow(dateIso: string, start?: string, end?: string): boolean {
  const d = datePart(dateIso);
  if (!d) return false;
  if (start && d < datePart(start)) return false;
  if (end && d > datePart(end)) return false;
  return true;
}

// This house's drug tests for the export: dated and windowed by the
// house-local date, as meetings are. Only this house's own records: the
// drug-tests create rule checks just that the writer administers the
// record's houseId, not that the resident lives there, so another house's
// admin can write one naming this resident (meetings are scoped the same
// way, activityTrust.ts). Returns what of this house's was left out, as
// counts; tests outside the requested period, and other houses' records, are
// not counted (the export only says it holds this house's records).
function drugTestsFor(
  tests: DrugTest[],
  houseId: string,
  timeZone: string,
  startDate: string | undefined,
  endDate: string | undefined
): { tests: DrugTest[]; excluded: DrugTestExclusions } {
  const own = tests
    .filter((t) => t.houseId === houseId)
    .map((t) => ({ ...t, testDate: testLocalDate(t.testDate, timeZone) }));
  return {
    tests: own.filter((t) => inWindow(t.testDate ?? "", startDate, endDate)),
    excluded: { undated: own.filter((t) => !t.testDate).length },
  };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Gathers, per resident, the profile + window-filtered drug tests and meeting
// activities. Returns the shared structure plus running counts. The only place
// that reads Firestore for the entitled branch.
async function gatherExportData(
  houseId: string,
  residents: ResidentRecord[],
  residentId: string | undefined,
  startDate: string | undefined,
  endDate: string | undefined,
  timeZone: string,
  isHouseAdmin: HouseAdminCheck
): Promise<Omit<ExportData, "disclosure">> {
  // Fetch each resident's drug tests + meetings concurrently. The previous
  // serial N+1 (2 awaits per resident, one resident at a time) made a
  // whole-house export's latency scale with resident count and risked the
  // callable timeout for large houses. Promise.all preserves resident order.
  const bundles: ResidentExport[] = await Promise.all(
    residents.map(async (resident) => {
      const rid = resident.id ?? residentId ?? "";

      const [allTests, allMeetings] = await Promise.all([
        getDrugTestsForGuest(rid) as Promise<DrugTest[]>,
        getMeetingActivitiesForGuest(rid) as Promise<Record<string, unknown>[]>,
      ]);
      const drugTests = drugTestsFor(allTests, houseId, timeZone, startDate, endDate);
      const meetings = await meetingExportFor(
        resident as Record<string, unknown>,
        rid,
        allMeetings,
        { timeZone, startDate, endDate, isHouseAdmin, decisionsFor: getDisputeDecisions }
      );

      return {
        resident,
        tests: drugTests.tests,
        meetings: meetings.rows,
        excluded: { drugTests: drugTests.excluded, meetings: meetings.excluded },
      };
    })
  );

  return {
    residents: bundles,
    counts: {
      residents: residents.length,
      drugTests: sum(bundles.map((b) => b.tests.length)),
      // Totals follow the counting rule: an approved dispute is listed (with
      // its outcome) but not counted.
      meetings: sum(bundles.map((b) => b.meetings.filter((m) => m.counted).length)),
    },
    excluded: {
      drugTests: sum(bundles.map(({ excluded: { drugTests: d } }) => d.undated)),
      meetings: sum(bundles.map(({ excluded: { meetings: m } }) => m.untrustedLogger + m.undated)),
    },
  };
}

// Lowest sellable tier whose `features.complianceExport` is true, per house type
// (justification §6b value ladder). Used only to phrase the upgrade prompt — the
// authoritative gate is `tierAllows(..., "complianceExport")`.
const COMPLIANCE_EXPORT_MIN_TIER: Record<HouseType, string> = {
  traditional: "Professional",
  oxford: "Plus",
};

// ─────────────────────────────────────────────────────────────────────────────
// complianceExport (RG-SPEC-09)
//
// Court/drug-court compliance export is the Professional+ differentiator. It
// turns captured drug-test and meeting-attendance data into a court-ready CSV
// artifact. The tier gate stays in place so the value ladder is real and the
// client can render the correct messaging:
//   • caller's tier lacks the capability → "upgrade_required" (which tier unlocks it)
//   • caller's tier includes it          → real CSV export ({ available: true })
//
// The export writes only its audit record (complianceExports, complianceAudit.ts).
// PII safety: only ids + counts are logged or recorded, never resident names,
// test results, or CSV contents.
// ─────────────────────────────────────────────────────────────────────────────
export const complianceExport = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Login required");

  const {
    houseId,
    residentId,
    startDate,
    endDate,
    format: requestedFormat,
    recipient,
    purpose,
  } = parseInput<z.infer<
    typeof complianceExportSchema
  >>(complianceExportSchema, request.data);
  const format = requestedFormat ?? "csv";

  const house = await getHouse(houseId);
  if (!house) throw new HttpsError("not-found", "House not found");

  // Owners (primary or co-owner) and managers only (owner decision
  // 2026-12-12), by live claims and the house-roles record (util/houseRoles):
  // peer leaders, residents and a just-revoked token are refused.
  const callerRole = await houseTierOf(request.auth.uid, houseId);
  if (callerRole !== "owner" && callerRole !== "manager") {
    throw new HttpsError(
      "permission-denied",
      "Only the house's owners and managers can export compliance data"
    );
  }

  // Gated on TIER CAPABILITY below, deliberately NOT on house entitlement.
  // These are different questions: tierAllows asks whether the plan includes
  // the feature, enforceHouseEntitlement asks whether it is currently paid for.
  // An operator who lapses keeps export access on purpose. This is the one
  // feature whose value peaks at churn: the records are theirs, sober living
  // operators can carry state licensing retention duties against them, and
  // withholding them over non-payment turns a cancellation into a dispute.
  // The loophole (subscribe once, export indefinitely) is accepted.
  // Do not add enforceHouseEntitlement here.
  const operator = await getUser(house.superAdminId);
  const sub = operator?.subscriptionMetadata;
  const tier = sub?.tier as TierKey | undefined;
  const houseType = (sub?.houseType ?? house.houseType) as HouseType;

  let entitled = false;
  if (tier) {
    try {
      entitled = tierAllows(houseType, tier, "complianceExport");
    } catch (err) {
      // Unknown tier/houseType combo ⇒ treat as not entitled. Log so a genuine
      // SUBSCRIPTION_TIERS misconfiguration (which would silently downgrade a
      // paying operator) is distinguishable from a real under-tier user.
      logger.error("complianceExport: tierAllows threw", {
        houseId,
        houseType,
        tier,
        err: (err as Error)?.message,
      });
      entitled = false;
    }
  }

  if (!entitled) {
    const requiredTier =
      COMPLIANCE_EXPORT_MIN_TIER[houseType] ??
      COMPLIANCE_EXPORT_MIN_TIER.traditional;
    logger.info("complianceExport: upgrade required", {
      houseId,
      status: "upgrade_required",
    });
    return {
      available: false,
      status: "upgrade_required" as const,
      feature: "complianceExport",
      requiredTier,
      spec: "RG-SPEC-09",
      message: `Compliance export is available on the ${requiredTier} plan and higher. Upgrade to enable court-ready exports.`,
    };
  }

  // ── Entitled: build the real export ─────────────────────────────────────────
  // Resolve the resident scope.
  let residents: ResidentRecord[];
  if (residentId) {
    const guest = (await getGuest(residentId)) as ResidentRecord | undefined;
    if (!guest || guest.houseId !== houseId) {
      throw new HttpsError("not-found", "Resident not found in this house");
    }
    residents = [{ ...guest, id: residentId }];
  } else {
    residents = (await getGuestsForHouse(houseId));
  }

  // Gather the shared in-memory structure once; both renderers consume it.
  // Meeting dates are the house-local date, as in the weekly summaries.
  const { timeZone } = resolveTimeZone((house as { timezone?: unknown }).timezone);
  const data: ExportData = {
    disclosure: { recipient, purpose },
    ...(await gatherExportData(
      houseId,
      residents,
      residentId,
      startDate,
      endDate,
      timeZone,
      claimsHouseAdminCheck()
    )),
  };

  const filenameBase = `compliance-${houseId}${
    residentId ? "-" + residentId : ""
  }`;
  const rendered =
    format === "pdf"
      ? { pdfBase64: (await renderPdf(data, houseId, startDate, endDate)).toString("base64") }
      : { csv: renderCsv(data) };

  // The audit record of this disclosure and each resident's accounting
  // entry, before anything leaves: none written, no export (complianceAudit.ts).
  try {
    await recordComplianceExport({
      houseId,
      residentId: residentId ?? null,
      guestIds: residents.map((r) => r.id).filter((id): id is string => typeof id === "string"),
      callerUid: request.auth.uid,
      callerRole,
      recipient,
      purpose,
      format,
      startDate: startDate ?? null,
      endDate: endDate ?? null,
      counts: data.counts,
      excluded: data.excluded,
    }, data.residents.flatMap(({ resident, tests, meetings }) =>
      // One accounting entry per included resident (complianceAudit.ts).
      typeof resident.id === "string"
        ? [{ guestId: resident.id, drugTests: tests.length, meetings: meetings.length }]
        : []
    ));
  } catch (err) {
    logger.error("complianceExport: audit record not written", { houseId, err });
    throw new HttpsError("internal", "Couldn't prepare the export. Please try again.");
  }

  logger.info("complianceExport: export generated", {
    houseId,
    residentId: residentId ?? null,
    format,
    counts: data.counts,
    excluded: data.excluded,
  });

  return {
    available: true,
    format,
    filename: `${filenameBase}.${format}`,
    ...rendered,
    counts: data.counts,
    excluded: data.excluded,
    spec: "RG-SPEC-09",
  };
});
