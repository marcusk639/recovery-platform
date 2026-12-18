/**
 * CSV and PDF renderers for the court compliance export (RG-SPEC-09,
 * callable/compliance.ts), and the shape both consume, so the two formats
 * can never drift apart.
 */
import { MeetingExclusions, MeetingRow } from "./complianceMeetings";
import { Disclosure, disclosureHeader, SCOPE_NOTE } from "./complianceNotice";

// Loosely-typed shapes for the data we export. We deliberately do NOT import
// the mobile entities — the callable owns the field contract it reads.
export interface DrugTest {
  houseId?: string;
  testDate?: string;
  result?: string;
  testType?: string;
  substancesDetected?: string[];
  observerName?: string;
  observedBy?: string;
  isRandom?: boolean;
  notes?: string;
}

export interface ResidentRecord {
  firstName?: string;
  lastName?: string;
  displayName?: string;
  moveInDate?: string;
  intakeDate?: string;
  moveOutDate?: string;
  legalStatus?: string;
  phase?: number | string;
  houseId?: string;
  id?: string;
}

/**
 * This house's drug tests the export leaves out and why (counts only, never
 * content). Other houses' records are never counted or mentioned.
 */
export interface DrugTestExclusions {
  /** No test date to place it by. */
  undated: number;
}


// In-memory per-resident export bundle.
export interface ResidentExport {
  resident: ResidentRecord;
  tests: DrugTest[];
  /** Every logged meeting in range, with its dispute outcome (see complianceMeetings). */
  meetings: MeetingRow[];
  excluded: { drugTests: DrugTestExclusions; meetings: MeetingExclusions };
}

export interface ExportData {
  /** Recipient, purpose and the Part 2 notice, printed first. */
  disclosure: Disclosure;
  residents: ResidentExport[];
  counts: { residents: number; drugTests: number; meetings: number };
  /** Totals of the records left out, over all residents. */
  excluded: { drugTests: number; meetings: number };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "N thing reason; ..." for the non-zero reasons; '' when nothing was left out. */
function exclusionNote(noun: string, parts: Array<[number, string]>): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, why]) => `${plural(n, noun)} ${why}`)
    .join("; ");
}

// Says how many of this house's records in the period were left out and why,
// naming no other resident (a court reader would otherwise take an empty
// section as "none exist").
export const drugTestExclusionNote = (e: DrugTestExclusions): string =>
  exclusionNote("drug test", [[e.undated, "with no test date"]]);

export const meetingExclusionNote = (e: MeetingExclusions): string =>
  exclusionNote("meeting", [
    [e.untrustedLogger, "not logged by the resident or current house staff"],
    [e.undated, "with no date"],
  ]);

// Escapes a single CSV value: wrap in double-quotes and double any internal
// quotes when the value contains a comma, quote, or newline.
function csvEscape(value: string | number | boolean): string {
  let str = String(value ?? "");
  // Neutralize spreadsheet formula injection: a cell beginning with =, +, -,
  // @, or a control char (tab/CR) is interpreted as a formula by Excel/Sheets.
  // Resident-controlled free text (notes, names, substances) flows into this
  // court-facing export, so prefix such values with a single quote. RFC-4180
  // quoting below still applies for commas/quotes/newlines.
  if (str.length > 0 && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvRow(fields: (string | number | boolean)[]): string {
  return fields.map(csvEscape).join(",");
}

export function residentLabel(r: ResidentRecord): string {
  return (
    r.displayName ||
    [r.firstName, r.lastName].filter(Boolean).join(" ") ||
    "Unknown"
  );
}

// Renders the court-ready CSV: scope and disclosure header, then the original
// layout, plus a "Not included" row under a section when something was left out.
export function renderCsv(data: ExportData): string {
  const header = [["Scope", SCOPE_NOTE], ...disclosureHeader(data.disclosure)];
  const lines: string[] = [...header.map((pair) => toCsvRow(pair)), ""];
  const notIncluded = (note: string) => {
    if (note) lines.push(toCsvRow(["Not included", note]));
  };

  for (const { resident, tests, meetings, excluded } of data.residents) {
    // Profile header block.
    lines.push(toCsvRow(["Resident", residentLabel(resident)]));
    lines.push(toCsvRow(["Move-in", resident.moveInDate ?? ""]));
    lines.push(toCsvRow(["Intake", resident.intakeDate ?? ""]));
    lines.push(toCsvRow(["Move-out", resident.moveOutDate ?? ""]));
    lines.push(toCsvRow(["Legal status", resident.legalStatus ?? "none"]));
    lines.push(toCsvRow(["Current phase", resident.phase ?? ""]));
    lines.push("");

    // Drug tests.
    lines.push("Drug Tests");
    lines.push(
      toCsvRow([
        "Test Date",
        "Result",
        "Type",
        "Substances",
        "Observer",
        "Random",
        "Notes",
      ])
    );
    for (const t of tests) {
      lines.push(
        toCsvRow([
          t.testDate ?? "",
          t.result ?? "",
          t.testType ?? "",
          (t.substancesDetected ?? []).join("; "),
          t.observerName ?? t.observedBy ?? "",
          t.isRandom === true,
          t.notes ?? "",
        ])
      );
    }
    notIncluded(drugTestExclusionNote(excluded.drugTests));
    lines.push("");

    // Meeting attendance.
    lines.push("Meeting Attendance");
    lines.push(
      toCsvRow(["Date", "Meeting", "Type", "Duration", "Verified", "Dispute", "Dispute History"])
    );
    for (const m of meetings) {
      lines.push(
        toCsvRow([
          m.date,
          m.meetingName,
          m.meetingType,
          m.duration,
          m.verified,
          m.dispute,
          m.disputeHistory,
        ])
      );
    }
    notIncluded(meetingExclusionNote(excluded.meetings));
    lines.push("");
  }

  return lines.join("\n");
}

// Renders the shared export data as a court-ready PDF buffer.
//
// pdfkit is lazy-loaded so the CSV and upgrade_required paths never pay its
// cold-start cost; built-in Helvetica only; the stream is collected into one
// Buffer, returned inline as base64 (large exports could move to Storage and a
// short-lived signed URL).
export async function renderPdf(
  data: ExportData,
  houseId: string,
  startDate: string | undefined,
  endDate: string | undefined
): Promise<Buffer> {
  const PDFDocument = (await import("pdfkit")).default;

  return await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const notIncluded = (note: string) => {
      if (note) doc.text(`Not included: ${note}`);
    };

    // Report header.
    doc
      .font("Helvetica-Bold")
      .fontSize(16)
      .text(`Compliance Report — ${houseId}`);
    if (startDate || endDate) {
      doc
        .font("Helvetica")
        .fontSize(10)
        .text(`Period: ${startDate ?? "—"} to ${endDate ?? "—"}`);
    }
    doc.font("Helvetica").fontSize(10).text(`${SCOPE_NOTE}.`);
    for (const [label, value] of disclosureHeader(data.disclosure)) doc.text(`${label}: ${value}`);

    data.residents.forEach((bundle, index) => {
      if (index > 0) doc.addPage();
      const { resident, tests, meetings, excluded } = bundle;

      // Resident title.
      doc.moveDown();
      doc.font("Helvetica-Bold").fontSize(14).text(residentLabel(resident));

      // Profile block.
      doc.moveDown(0.5).font("Helvetica").fontSize(10);
      doc.text(`Move-in: ${resident.moveInDate ?? "—"}`);
      doc.text(`Intake: ${resident.intakeDate ?? "—"}`);
      doc.text(`Move-out: ${resident.moveOutDate ?? "—"}`);
      doc.text(`Legal status: ${resident.legalStatus ?? "none"}`);
      doc.text(`Current phase: ${resident.phase ?? "—"}`);

      // Drug tests.
      doc.moveDown().font("Helvetica-Bold").fontSize(12).text("Drug Tests");
      doc.font("Helvetica").fontSize(9);
      if (tests.length === 0) {
        doc.text("No drug tests in range.");
      } else {
        for (const t of tests) {
          const substances = (t.substancesDetected ?? []).join("; ");
          doc.text(
            [
              t.testDate ?? "—",
              t.result ?? "—",
              t.testType ?? "—",
              substances || "—",
              t.observerName ?? t.observedBy ?? "—",
              t.isRandom === true ? "Random" : "Scheduled",
              t.notes ?? "",
            ]
              .filter((part) => part !== "")
              .join(" · ")
          );
        }
      }
      notIncluded(drugTestExclusionNote(excluded.drugTests));

      // Meeting attendance.
      doc
        .moveDown()
        .font("Helvetica-Bold")
        .fontSize(12)
        .text("Meeting Attendance");
      doc.font("Helvetica").fontSize(9);
      if (meetings.length === 0) {
        doc.text("No meetings in range.");
      } else {
        for (const m of meetings) {
          doc.text(
            [
              m.date || "—",
              m.meetingName || "—",
              m.meetingType || "—",
              m.duration !== "" ? String(m.duration) : "—",
              m.verified ? "Verified" : "Unverified",
              `Dispute: ${m.dispute}`,
              ...(m.disputeHistory ? [m.disputeHistory] : []),
            ].join(" · ")
          );
        }
      }
      notIncluded(meetingExclusionNote(excluded.meetings));
    });

    doc.end();
  });
}
