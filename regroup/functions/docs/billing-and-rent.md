# Billing, rent and Stripe config in regroup/functions

Moved word for word (bar paths) from `regroup/functions/CLAUDE.md` ("Domain Rules", "Webhook security", "Secrets") and
`regroup/CLAUDE.md` ("Subscription model") when they became AGENTS.md files, which keep a summary. Read the section
for the code you are changing. Callable contracts, refunds and disputes, the paywall and house roles have their own
files under `.claude/rules/` at the repo root (listed in `../AGENTS.md`).

## Subscription model

6-tier flat pricing, monthly or annual (`SUBSCRIPTION_TIERS` in `src/config.ts`: three Traditional and three Oxford
tiers; each tier has a separate `_ANNUAL` price), selected at checkout and gated by `TIER_BILLING_ENABLED` /
`isTierBillingEnabled()`: with the flag off, `createOperatorSubscription` refuses (`failed-precondition`) instead of
falling back. Prices are the owner's: `../../docs/go-to-market/monetization.md`.

The legacy per-house + per-guest **quantity callables** are gone (2026-09-30; no operators remained on it):
`updateSubscriptionGuests` / `updateSubscriptionHouses` only track tier-cap occupancy and raise `failed-precondition`
for a subscription with no `tier`. The legacy two-item code is still in `src/api/stripe.ts` (`createSubscription`,
`initializeSubscription`, the tier-less branch of `reactivateSubscription`, the bundle coupons), unreachable from
checkout and reactivation, which refuse tier-less records; `applyBundleDiscount` still applies coupons to a tier-less
subscription if one exists. `OperatorSubscription` tracks Stripe `customerId`/`subscriptionId`; tier subs carry a
single `subscriptionItemId`, not the old `items.houseItemId`/`guestItemId` pair. The property cap counts keys of
`users/{uid}.subscriptionMetadata.houses`.

**Tier keys differ per catalog:** traditional `starter`/`professional`/`enterprise`, Oxford `standard`/`plus`/`network`. No key is in both. Owner decision (2026-11-10, #225): the plan chosen at checkout sets the house type. `createHouses` writes the plan's `houseType` (never the client's), and `setOxfordEnabled` refuses a switch; changing it means a new subscription. `tierForPriceId` (`util/tierPricing.ts`) maps a Stripe price back to its tier.

The house's initial `subscriptionStatus` comes from the operator's status: `createHouses` writes it in its transaction, and `setHouseSubscriptionStatusOnCreate` (`triggers/firestore/index.ts`, on every `houses/{houseId}` create) re-derives it from `users/{superAdminId || ownerId}.subscriptionMetadata.status`. An unrecognised or missing operator status is stamped `canceled` (deny) and logged as `house.created_without_subscription`.

## Tier capabilities (value ladder, P-7/P-8)

Each tier in `SUBSCRIPTION_TIERS` carries a `features` map (`automatedRentCollection`, `multiProperty`, `complianceExport`, `analytics`, `whiteLabel`) expressing the value ladder. Gate features at their real call site with `tierAllows(houseType, tier, featureKey)` (`util/tierPricing.ts`) — **compose with the `maxResidents`/`maxProperties` caps, don't replace them**. Currently enforced: `multiProperty` in `updateSubscriptionHouses` (capability-specific error before the numeric cap); `complianceExport` in the `complianceExport` callable (`callable/compliance.ts`, RG-SPEC-09 — returns `upgrade_required` when the tier lacks it, else a real court/drug-court export of drug tests + meeting attendance, issue #31: `format: "csv"` (default; returns `csv`) or `"pdf"` (returns `pdfBase64`)); and `analytics` in the `rentRoiMetrics` callable (`callable/analytics.ts`, RG-TRACK — returns `upgrade_required` else rent-collection ROI metrics, issue #32). The remaining flags (`automatedRentCollection`, `whiteLabel`) are defined value-ladder labels; do not gate a capability that has no real feature behind it.

**Read-only money/PHI note:** both `complianceExport` and `rentRoiMetrics` are read-only and log only ids + aggregate counts (never names, test results, or amounts per resident). `payments` docs store `amount` in integer **cents** (`handlePaymentIntentSucceeded` writes `paymentIntent.amount` as is; its `amountDollars` is only for notification copy), the same unit as `guests.rentOwed`; `rentRoiMetrics` sums it without converting. `rentRoiMetrics` returns `collectedGrossCents`, `refundedCents`, `collectedNetCents` (gross − refunds), `outstandingCents`, `overdueResidentCount`, and `onTimeRatePct`/`duePaymentCount`. Refunds are recorded by the `charge.refunded` webhook handler as `payments.refundedAmountCents` (cents); on-time uses `payments.dueDate`, the guest's `rentDueDate` captured at charge time in `handlePaymentIntentSucceeded` (an approximation — no per-charge schedule history). `hoursSavedEstimate` (#32) credits `MINUTES_SAVED_PER_STRIPE_COLLECTION` (10) minutes per windowed payment with a `stripePaymentIntentId` (autopay or the resident's own Stripe payment; manual records have none), with `automatedCollectionCount`; it is labelled an estimate in `caveats`. The phone's Payment Dashboard shows it in `RentRoiCard` (the owner and money staff, i.e. managers, as `listHousePayments` admits; plan-gated). On-time compares the house-local payment day with `dueDate`.

Oxford Network has `availableForSale: false` (P-8) — `isTierAvailableForSale()` blocks it in `createOperatorSubscription` checkout while keeping the tier defined. Absent flag ⇒ sellable.

### Bundle discounts (dormant)

`api/stripe.ts` (`getBundleCoupon`, `applyBundleDiscountToSubscription`, `removeBundleDiscount`) is legacy per-house code and never fires: the `applyBundleDiscount` callable early-returns for any sub carrying a `tier`, and every surviving sub is a tier sub. Do not wire it to tiers without a pricing decision (tier level already prices multi-property; pricing gate P-6). Coupons exist in Stripe test mode only.

## Rent charges

Oxford houses are never charged this way: their dues are the members' equal expense share (`ees-records`), and `rentSettingsOf` and the rules keep price charging off there. When a house's charging turned on lives in server-only `rentHouseStates/{houseId}`, never on the house doc. Its writer is `onHouseRentSettingsWrite` (`triggers/firestore/houseRentSettings.ts`, retried): on a change to `rentFrequency`, `monthlyRent`, `weeklyRent`, `timezone` or `houseType` it stamps the house-local start day when charging turns on and clears it when charging turns off, deciding from the current house doc so redelivered or out-of-order events converge. `src/rent/chargeResident.ts` is the only writer that adds rent to `rentOwed` (hourly `rentCharges` job, `onGuestWrite`, catch-up). Records live in server-only `rentAccounts` / `rentCharges`; a charge's `guestUserId` is the record's account when charged, and `onGuestLinkedRestamp` fills an empty one when the record later links to an account (`rent/chargeAccountStamp.ts`, never moving a set one). The rules let managers and owners (rank >= 2) and the charged resident read them, as payments. The stop switch and reversals: `server-switches.md`.

## Rent refunds and disputes

Rent is a destination charge with `application_fee_amount`, so a refund or a dispute debits the PLATFORM. `webhooks/transferReversals.ts` takes the house's share back from its transfer (`webhooks/houseShare.ts`: the rent less `metadata.platformMarginCents`), as a running total, once per refund id or dispute id. App refunds (`refundRentPayment`) never set `reverse_transfer` or `refund_application_fee`: the webhook makes the reversal, so app and Dashboard refunds follow one policy. A refund that fails after it was made (`refund.failed`, or `refund.updated` / `charge.refund.updated` failed or canceled; the webhook endpoint must list `refund.updated`, which Stripe sends for every refund, as `charge.refund.updated` is deprecated) is undone by `webhooks/refundFailure.ts`: the house is owed a payback, kept in server-only `refundPaybacks/{refundId}` and retried hourly; the rent balance is reconciled; the owners get one push. Disputes (`webhooks/paymentDisputeEvents.ts`) act on the dispute as `disputes.retrieve` returns it now, never on the event payload. The evidence (`src/disputes/`) is the neutral rent ledger only, and auto-respond is OFF on the live account. **Before changing any of this, read the full text in `.claude/rules/regroup-refunds-disputes.md`** at the repo root: idempotency keys, claims and retries, push copy, how disputes and refunds share the rent cap, evidence submission timing, and the test-mode confirmations (RENT-060, -061, -063, -064). Operating it: `../../docs/operations/rent-refunds-and-disputes-runbook.md`.

## Stripe webhooks

`webhooks/stripeWebhook.ts` uses Stripe signature verification (`stripe.webhooks.constructEvent`). Never process a webhook payload without verifying the signature first.

Subscription events (`customer.subscription.created`/`updated`) re-read the subscription from Stripe and write that state, not the payload's, to the `subscriptions` doc, the operator's houses and `users/{uid}.subscriptionMetadata.status` (`webhooks/subscriptionState.ts`), so a late or out-of-order event can't move it backwards. `cancelling` there means set to cancel at period end. A subscription with no `subscriptions` doc is skipped before any Stripe call.

Subscription events `stripeEvents` handles: `customer.subscription.created`/`updated`/`deleted`/`trial_will_end`, `invoice.payment_succeeded`/`payment_failed`/`payment_action_required`. The live endpoint's event list must include every one (`regroup/e2e`'s `webhooks:drift` compares the live endpoints with `regroup/e2e/src/stripeWebhooks.ts`). `trial_will_end` and `payment_action_required` only push to the operator (`webhooks/subscriptionNotices.ts`). A subscription whose metadata has `regroup_launch_cancel: "true"` is canceled everywhere with no push: those are the launch cancellations of the legacy subscriptions (`legacy:cancel`, go-live runbook C7b), whose subscribers are all outdated, inactive or test accounts (owner, 2026-11-27), so no notice goes out. `legacy:cancel` refuses, before listing anything, a key whose own account (`GET /v1/account`) isn't Regroup's `acct_1GfryQKsstp3aqoP` (it reuses `stripe:verify-live`'s `EXPECTED_ACCOUNT`), and a failed account lookup.

## Config and secrets

How to set, rotate and check every env var and secret: `../../docs/operations/environment-and-secrets.md`.

The `defineSecret` set (`src/config.ts`): `STRIPE_SECRET_KEY`, `STRIPE_CLIENT_ID`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_TEST_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `STRIPE_CONNECT_TEST_WEBHOOK_SECRET`, `SENDGRID_API_KEY`, `RECOVERY_PLATFORM_API_KEY` and `GOOGLE_MAPS_API_KEY`. Plain `process.env` config is templated in `functions/.env.example`; `scripts/preflight-billing.js` (`CONFIG_REQUIRED`) hard-requires `STRIPE_API_VERSION`, the 12 tier price ids (`STRIPE_PRICE_TRAD_*` / `STRIPE_PRICE_OXFORD_*`, monthly and `_ANNUAL`) and `CONNECT_BASE_URL` (`util/connectUrls.ts` throws without it, so no house can connect a bank account). `TIER_BILLING_ENABLED`, `RECOVERY_API_BASE_URL` and `WEB_BASE_URL` (invitation links, optional) are read too. The setup runbook (`../../docs/launch-readiness/billing-go-live-runbook.md`) does set `STRIPE_CONNECT_WEBHOOK_SECRET`.

The legacy `STRIPE_HOUSE_PRICE_ID` / `STRIPE_GUEST_PRICE_ID` / `STRIPE_OXFORD_PRICE_ID` are still read at module load in `api/stripe.ts` (`planIds`, `HOUSE_PRICE_ID`, `OXFORD_PRICE_ID`), but only legacy two-item code uses them: `createSubscription` / `initializeSubscription` (behind `createOperatorSubscription`'s unreachable legacy block), and the tier-less branch of `reactivateSubscription` with `createItemsFromMetadata` (the callable refuses tier-less records first). Preflight no longer requires them, so in a tier-only deploy they are undefined.

**One Stripe API version pin.** `util/stripe.ts` and `api/stripe.ts` both import `STRIPE_API_VERSION` from `util/stripeApiVersion.ts`: the pinned `2026-01-28.clover`, overridden for every client when `STRIPE_API_VERSION` is set (an empty value counts as unset). Preflight compares the deployed value with the pin. The pin governs outbound calls only; webhook payload shape follows the endpoint's API version in the Stripe Dashboard.

**Stripe API `2026-01-28.clover`:** the period end is on the subscription item (`items.data[n].current_period_end`), not the subscription; `billing_cycle_anchor` is the cycle's start.
