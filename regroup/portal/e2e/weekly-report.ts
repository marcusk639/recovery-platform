// The resident compliance export (ComplianceExport.tsx): the button, the form
// that asks who the report is for and why (owner decision 2026-12-15), the
// sandboxed print view, and the server's records of it (complianceExports and
// complianceDisclosures, written by recordWeeklyReportExport; server-only).
import type { Page } from '@playwright/test';
import { admin } from './helpers';

export const exportButton = (page: Page) => page.getByTestId('export-compliance-report');
export const disclosureForm = (page: Page) => page.getByTestId('export-compliance-report-form');
export const printView = (page: Page) => page.frameLocator('[data-testid="print-view"]');

export const RECIPIENT = 'E2E County Drug Court';
export const PURPOSE = 'E2E weekly check-in';

// Opens the form, fills it and submits it.
export async function exportWeeklyReport(
  page: Page,
  basis: { recipient: string; purpose: string } = { recipient: RECIPIENT, purpose: PURPOSE },
): Promise<void> {
  await exportButton(page).click();
  const form = disclosureForm(page);
  await form.getByLabel('Recipient').fill(basis.recipient);
  await form.getByLabel('Purpose').fill(basis.purpose);
  await form.getByRole('button', { name: 'Export', exact: true }).click();
}

// The weekly report export records, as the server wrote them.
export async function weeklyReportRecords() {
  const snap = await admin()
    .collection('complianceExports')
    .where('kind', '==', 'weeklyReport')
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as { id: string } & Record<string, any>);
}

export async function disclosureEntry(exportId: string, guestId: string) {
  const doc = await admin().doc(`complianceDisclosures/${exportId}_${guestId}`).get();
  return doc.exists ? doc.data()! : null;
}
