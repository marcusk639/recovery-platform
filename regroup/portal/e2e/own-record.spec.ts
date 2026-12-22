// Decision D26 (with the rules' D24): a peer leader's own resident record has no
// staff notes, and their own documents open read-only as "My Documents". D23: a
// peer leader can't file a drug test on themselves. Other records are unchanged.
import { makePeerLeader, uidOf } from './fixtures';
import { admin, expect, reseed, signInAs, test } from './helpers';
import type { Page } from '@playwright/test';

const HOUSE = 'test-house-123';
const OWN = 'guest-b'; // Bob Rivera, linked below to the peer leader's account
const record = (guestId: string) => `/houses/${HOUSE}/residents/${guestId}`;

test.beforeEach(async () => {
  await reseed();
  await makePeerLeader('manager');
  await admin()
    .doc(`guests/${OWN}`)
    .update({ userId: await uidOf('manager') });
});

// A full page load asks for the tier again, and until it answers nobody is
// treated as an owner or manager, so an absence checked earlier would prove
// nothing. Every page load here waits for that answer.
const tierAnswer = (page: Page) => page.waitForResponse((r) => r.url().includes('/myHouseTiers') && r.ok());

async function signInAsPeerLeader(page: Page) {
  const tiers = tierAnswer(page);
  await signInAs(page, 'manager');
  await tiers;
}

async function open(page: Page, url: string) {
  const tiers = tierAnswer(page);
  await page.goto(url);
  await tiers;
  await expect(page.getByText('Checking your access...')).toHaveCount(0);
}

test("a peer leader's own record has no staff notes, and its documents are theirs, read-only", async ({
  page,
}) => {
  await signInAsPeerLeader(page);
  await open(page, record(OWN));
  await expect(page.getByTestId('record-header')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'My Documents' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Staff notes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'My Documents' }).click();
  await expect(page.getByTestId('document-list-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('upload-document-button')).toHaveCount(0);
});

test("a peer leader's own staff notes are refused by URL, and their documents stay read-only", async ({
  page,
}) => {
  await signInAsPeerLeader(page);
  await open(page, `${record(OWN)}/notes`);
  await expect(page.getByTestId('own-record-refused')).toBeVisible({ timeout: 20_000 });
  await open(page, `${record(OWN)}/documents`);
  await expect(page.getByTestId('document-list-screen')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('upload-document-button')).toHaveCount(0);
  // The shift log lists a resident's notes when its URL names them.
  await open(page, `/houses/${HOUSE}/shift-log?type=resident_note&guestId=${OWN}`);
  await expect(page.getByTestId('own-record-refused')).toBeVisible({ timeout: 20_000 });
});

test("another resident's record keeps its staff notes and staff documents", async ({ page }) => {
  await signInAsPeerLeader(page);
  await open(page, record('guest-a'));
  await expect(page.getByTestId('record-header')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'Staff notes' })).toBeVisible();
  await page.getByRole('button', { name: 'Documents' }).click();
  await expect(page.getByTestId('upload-document-button')).toBeVisible({ timeout: 15_000 });
});

test("a peer leader can't pick themselves for a drug test (D23)", async ({ page }) => {
  await signInAsPeerLeader(page);
  await page.locator('#nav-drug-tests').click();
  await page.getByTestId('fab-log-test').click();
  await expect(page.getByText('Select Guest', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Test GuestA', { exact: true })).toBeVisible();
  await expect(page.getByText('Bob Rivera', { exact: true })).toHaveCount(0);
});
