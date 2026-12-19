// The resident compliance export as round 2 left it (owner decision
// 2026-12-15): the owner or a manager says who the report is for and why, the
// server (recordWeeklyReportExport) records the export and the resident's
// accounting of disclosures, and only then does the report print, with the
// recipient, purpose and the 42 CFR part 2 notice. A refusal shows a fixed
// message, never the server's text, and nothing prints. A peer leader gets no
// button at all (reports.spec.ts).
import type { Page } from '@playwright/test';
import { getAuth } from 'firebase-admin/auth';
import { setWeekStats, weekStart } from './fixtures';
import { admin, expect, reseed, removeFromHouse, signInAs, test } from './helpers';
import { HOUSE } from './later-fixtures';
import {
  disclosureEntry,
  disclosureForm,
  exportButton,
  exportWeeklyReport,
  printView,
  PURPOSE,
  RECIPIENT,
  weeklyReportRecords,
} from './weekly-report';

const RECORD = `/houses/${HOUSE}/residents/guest-a`;
const DEMO_HOUSE = 'test-house-demo';
const REFUSED = "Only the house's owners and managers can export compliance reports.";

test.beforeEach(async () => {
  reseed();
  await setWeekStats('guest-a', { choresCompleted: 1, meetingsAttended: 2 });
});

async function openRecord(page: Page) {
  await signInAs(page, 'manager');
  await page.goto(RECORD);
  await expect(page.getByTestId('record-header')).toBeVisible({ timeout: 20_000 });
}

const sixDaysAfter = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);

test("an owner's export is recorded with the resident's disclosure, then prints with the notice", async ({
  page,
}) => {
  await openRecord(page);
  await exportWeeklyReport(page);
  const body = printView(page).locator('body');
  await expect(body).toContainText('Weekly Compliance Report', { timeout: 15_000 });
  await expect(body).toContainText(`Recipient: ${RECIPIENT}`);
  await expect(body).toContainText(`Purpose: ${PURPOSE}`);
  await expect(body).toContainText('protected by Federal confidentiality rules (42 CFR part 2)');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  const records = await weeklyReportRecords();
  expect(records).toHaveLength(1);
  const [record] = records;
  expect(record).toMatchObject({
    kind: 'weeklyReport',
    houseId: HOUSE,
    residentId: 'guest-a',
    guestIds: ['guest-a'],
    callerRole: 'owner',
    recipient: RECIPIENT,
    purpose: PURPOSE,
    format: 'pdf',
    startDate: weekStart(),
    endDate: sixDaysAfter(weekStart()),
  });
  expect(record.categories).toEqual(expect.arrayContaining(['profile', 'meetings', 'chores']));
  const user = await getAuth().getUserByEmail('test-manager@rats-e2e.com');
  expect(record.callerUid).toBe(user.uid);

  const entry = await disclosureEntry(record.id, 'guest-a');
  expect(entry).toMatchObject({
    exportId: record.id,
    kind: 'weeklyReport',
    houseId: HOUSE,
    guestId: 'guest-a',
    exporterRole: 'owner',
    recipient: RECIPIENT,
    purpose: PURPOSE,
    format: 'pdf',
    startDate: weekStart(),
  });
  // The resident's accounting names the exporter's role, never who they are.
  expect(entry).not.toHaveProperty('callerUid');
});

test('a blank recipient or purpose is refused by the form; nothing is recorded or printed', async ({
  page,
}) => {
  await openRecord(page);
  await exportButton(page).click();
  const form = disclosureForm(page);
  const submit = form.getByRole('button', { name: 'Export', exact: true });
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('Enter who the report is for.');
  await form.getByLabel('Recipient').fill(RECIPIENT);
  await form.getByLabel('Purpose').fill('   ');
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText('Enter why the report is being shared.');
  // Cancel closes the form and leaves the button.
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(disclosureForm(page)).toHaveCount(0);
  await expect(exportButton(page)).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-testid="print-view"]')).toHaveCount(0);
  expect(await weeklyReportRecords()).toHaveLength(0);
});

test('an owner removed from the house after the form opened is refused with the fixed message', async ({
  page,
}) => {
  await openRecord(page);
  await exportButton(page).click();
  await removeFromHouse('manager');
  const form = disclosureForm(page);
  await form.getByLabel('Recipient').fill(RECIPIENT);
  await form.getByLabel('Purpose').fill(PURPOSE);
  await form.getByRole('button', { name: 'Export', exact: true }).click();
  const alert = page.getByRole('alertdialog');
  await expect(alert).toContainText('Export Failed', { timeout: 15_000 });
  await expect(alert).toContainText(REFUSED);
  await expect(page.locator('[data-testid="print-view"]')).toHaveCount(0);
  expect(await weeklyReportRecords()).toHaveLength(0);
});

test("the demo account is refused with the fixed message, not the server's own text", async ({
  page,
}) => {
  // The seeded App Review demo account (S5: the `demo` claim, staff of its demo
  // house, password public by design). Its house has no resident, so add one.
  const guest = (await admin().doc('guests/guest-b').get()).data()!;
  await admin()
    .doc('guests/guest-demo')
    .set({
      ...guest,
      id: 'guest-demo',
      userId: '',
      houseId: DEMO_HOUSE,
      firstName: 'Demo',
      lastName: 'Resident',
      displayName: 'Demo Resident',
    });
  await setWeekStats('guest-demo', { choresCompleted: 1 });
  await page.goto(`/houses/${DEMO_HOUSE}/residents`);
  await page.locator('#sign-in-email').fill('demo_user@appdemo.net');
  await page.locator('#sign-in-password').fill('DemoUser1');
  await page.locator('#sign-in-submit').click();
  await expect(page.locator('#nav-residents')).toBeVisible({ timeout: 20_000 });
  await page.goto(`/houses/${DEMO_HOUSE}/residents/guest-demo`);
  await expect(page.getByTestId('record-header')).toBeVisible({ timeout: 20_000 });
  await exportWeeklyReport(page);
  const alert = page.getByRole('alertdialog');
  await expect(alert).toContainText('Export Failed', { timeout: 15_000 });
  await expect(alert).toContainText(REFUSED);
  await expect(alert).not.toContainText('demo mode');
  await expect(page.locator('[data-testid="print-view"]')).toHaveCount(0);
  expect(await weeklyReportRecords()).toHaveLength(0);
});
