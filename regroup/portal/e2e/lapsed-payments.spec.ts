// Owner decision OD-3: "A lapsed operator should still be able to refund and
// answer disputes." A lapsed house's owner or manager reaches the Payment
// Dashboard (refunds and payment-dispute evidence) and nothing else; peer
// leaders and every other page stay behind the paywall.
import type { Page } from '@playwright/test';
import { Timestamp } from 'firebase-admin/firestore';
import { makePeerLeader } from './fixtures';
import { admin, expect, fillSignIn, reseed, test } from './helpers';

const HOUSE = 'test-house-123';
const MANAGER = 'test-manager@rats-e2e.com';
// signInAs waits for the house tabs, which a lapsed house never shows.
const signInOn = async (page: Page, path: string) => {
  await page.goto(path);
  await fillSignIn(page, MANAGER);
};
const lapse = () =>
  admin().doc(`houses/${HOUSE}`).update({ subscriptionStatus: 'canceled', guestGraceEndsAt: null });

test.beforeEach(async () => {
  await reseed();
  await lapse();
});

test("the paywall links a lapsed house's owner to refunds and payment disputes", async ({
  page,
}) => {
  await signInOn(page, `/houses/${HOUSE}/residents`);
  await expect(page.getByTestId('subscription-required-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('guest-list-item')).toHaveCount(0);
  await page.locator('#lapsed-payments-link').click();
  await expect(page.getByTestId('payment-dashboard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('lapsed-payments-banner')).toBeVisible();
  // Lapsed mode: no recording payments, no other sections.
  await expect(page.getByTestId('manual-payment-fab')).toHaveCount(0);
  await expect(page.locator('#nav-residents')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/houses/${HOUSE}/payments$`));
});

// A card payment as the webhook writes it, refundable: its id is its PaymentIntent
// (mobile rentRefunds.ts canRefundPayment). The seed's card payments aren't.
const REFUNDABLE = 'pi_e2e_lapsed_refundable';
// A disputed rent payment whose dispute awaits staff evidence, as the dispute
// webhook records it (functions disputes/staffEvidence.ts awaitsStaffEvidence).
const DISPUTED = 'pi_e2e_lapsed_disputed';
const card = (id: string, extra: object = {}) =>
  admin()
    .doc(`payments/${id}`)
    .set({
      id,
      guestId: 'guest-b',
      houseId: HOUSE,
      amount: 5000,
      description: 'Rent Payment',
      status: 'succeeded',
      stripePaymentIntentId: id,
      createdAt: Timestamp.now(),
      ...extra,
    });
const addMoneyToAnswer = async () => {
  await card(REFUNDABLE);
  await card(DISPUTED, { disputed: true });
  await admin()
    .doc('paymentDisputes/dp_e2e_lapsed')
    .set({
      houseId: HOUSE,
      isRent: true,
      evidenceState: 'pending',
      status: 'needs_response',
      paymentIntentId: DISPUTED,
      amountCents: 5000,
      dueBy: Timestamp.fromMillis(Date.now() + 7 * 86400000),
    });
};

// Decision D19: Refund and Add evidence stay; recording payments doesn't.
test('the Payment Dashboard opened by URL is in lapsed mode, with refunds and evidence', async ({ page }) => {
  await addMoneyToAnswer();
  await signInOn(page, `/houses/${HOUSE}/payments`);
  await expect(page.getByTestId('payment-dashboard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('lapsed-payments-banner')).toBeVisible();
  await expect(page.getByTestId(`refund-button-${REFUNDABLE}`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId(`dispute-evidence-button-${DISPUTED}`)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('manual-payment-fab')).toHaveCount(0);
  await expect(page.getByTestId('outstanding-stat')).toBeDisabled();
});

test('a lapsed house keeps its other pages behind the paywall', async ({ page }) => {
  await signInOn(page, '/');
  await expect(page.getByRole('heading', { name: 'All houses' })).toBeVisible({ timeout: 15_000 });
  for (const section of ['', '/disputes', '/payments/balances', '/activities']) {
    await page.goto(`/houses/${HOUSE}${section}`);
    await expect(page.getByTestId('subscription-required-screen')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('payment-dashboard-screen')).toHaveCount(0);
  }
});

test('the all-houses table links the lapsed house to its refunds', async ({ page }) => {
  await signInOn(page, '/');
  const row = page.getByRole('row', { name: /E2E Test House/ });
  await expect(row.getByText('Subscription ended')).toBeVisible({ timeout: 15_000 });
  await row.getByRole('link', { name: 'Refunds and payment disputes' }).click();
  await expect(page.getByTestId('payment-dashboard-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('lapsed-payments-banner')).toBeVisible();
});

test("a lapsed house's peer leader gets no refunds or payment disputes", async ({ page }) => {
  await makePeerLeader('manager');
  await signInOn(page, `/houses/${HOUSE}/payments`);
  await expect(page.getByTestId('subscription-required-screen')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#lapsed-payments-link')).toHaveCount(0);
  await expect(page.getByTestId('payment-dashboard-screen')).toHaveCount(0);
});
