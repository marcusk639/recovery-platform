# Homegroups billing: Stripe internals in Cloud Functions

How `homegroups/functions` configures Stripe, resolves prices and makes the paid group flows safe to retry. Read this before changing anything under `src/callable/*Subscription*`, `createIntergroup`, `upgradeIntergroupTier`, `src/http/stripeWebhook.ts` or `src/utils/{stripe,stripeUtils,stripeKeyMode,stripeEventLock,groupCreation*}.ts`. Cross-package Stripe rules are in [`../../AGENTS.md`](../../AGENTS.md).

## Accounts

- Production charges through the **Regroup LLC** account (`acct_1RJRFiRuYQlYKoSl`, live).
- Emulators and staging use the **Homegroups App sandbox** (`acct_1RNFH5ID2FGlm411`, Stripe CLI profile `homegroups`).
- Provenance: `docs/launch-readiness/stripe-live-config-log-2026-11-21.md` at the repo root.

## Configuration

- Every Stripe value a function reads comes from Secret Manager in the function's project. The names are listed in `src/utils/runtimeSecrets.ts` (`RUNTIME_SECRET_NAMES`). That includes the non-secret ones (`STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRODUCT_ID_GROUP`, `STRIPE_PRODUCT_ID_INTERGROUP_A/B`), so each sits next to the key it must match. There is no committed functions `.env`.
- 2nd-gen functions get the secrets from `setGlobalOptions` in `src/index.ts`; 1st-gen triggers get them only by being built from `functionsV1WithSecrets` (`src/utils/v1Functions.ts`). A name missing from `RUNTIME_SECRET_NAMES` is undefined in production even if the secret exists.
- **Test-mode switch:** `src/utils/stripe.ts` uses the whole `STRIPE_TEST_*` set whenever `STRIPE_TEST_SECRET_KEY` is present. In Dec 2026, 1st-gen triggers still carried a plain-text `STRIPE_TEST_SECRET_KEY` from old deploys and ran in test mode while everything else ran live. Never set `STRIPE_TEST_*` in production.
- **Key-mode guards** (`src/utils/stripeKeyMode.ts`): the functions emulator refuses a live secret key (`assertNotLiveInEmulator`), and `getPublishableKey()` refuses a publishable key whose live/test mode differs from the secret key's (`matchingPublishableKey`). The unauthenticated `getStripePublishableKey` callable serves that key to both clients.
- Required env vars are checked lazily on first Stripe use, not at module load: secrets are not available while `firebase deploy` analyses the source.

## Products and prices

| Plan              | Product export (env var)                                  | Price                        |
| ----------------- | --------------------------------------------------------- | ---------------------------- |
| Group admin       | `productIdGroup` (`STRIPE_PRODUCT_ID_GROUP`)              | $24/year (D-1)               |
| Intergroup Tier A | `productIdIntergroupA` (`STRIPE_PRODUCT_ID_INTERGROUP_A`) | $99/year, up to 10 groups    |
| Intergroup Tier B | `productIdIntergroupB` (`STRIPE_PRODUCT_ID_INTERGROUP_B`) | $249/year, `maxGroups: 9999` |

- All three are exported from `src/utils/stripe.ts`. Price decisions: `homegroups/docs/go-to-market/monetization.md` (D-1; $12/year was the earlier shipped price) and the repo-root `docs/go-to-market/_shared/pricing.md`.
- **Never hardcode a price ID.** `getDefaultPriceForProduct()` returns `STRIPE_PRICE_ID_*` when that env var is set (none are in `RUNTIME_SECRET_NAMES`, so in production they are unset), and otherwise the product's `default_price`. With neither it throws `Product <id> has no default price set` and every checkout for that product fails. After creating a product in either account, set its default price in the Dashboard.
- `getGroupAnnualPrice()` (`src/utils/groupPrice.ts`) rejects a group price that is not a fixed USD amount billed yearly, because clients render it as "$X/year".
- Each price carries a lookup key in both accounts: `homegroups_group_yearly`, `homegroups_intergroup_a_yearly`, `homegroups_intergroup_b_yearly`. No code reads them yet; a new script should resolve prices by lookup key, not by ID.

## Intergroups and treatment centers

- Checkout for a new intergroup, district, area or treatment center goes through the `createIntergroup` callable (`type: "treatment_center"` for treatment-center onboarding). Tier A to Tier B upgrades go through `upgradeIntergroupTier`.
- `createIntergroup` accepts optional `successUrl` / `cancelUrl` and checks their origin against `ALLOWED_REDIRECT_ORIGINS` in `src/callable/createIntergroup.ts`. Update that list when the web origin changes.
- `intergroups/{id}`: `createdBy` is the creator's UID and never changes; `adminUids` is the permission list. The creator is added to `adminUids` on creation. Admin-gated callables (`upgradeIntergroupTier`, the facility callables) check `adminUids`.

## Claiming a group: `requestAdminAccessWithSubscription`

- The group document's Stripe fields (`stripeCustomerId`, `stripeSubscriptionId`, `subscriptionStatus`, and the rest) are written exactly once, in the same Firestore transaction that grants `admins` / `isClaimed`, never beforehand. A losing concurrent caller's Stripe IDs must never be visible anywhere, so a race has nothing to corrupt.
- `stripeSubscriptionAttempt` on the group is internal bookkeeping for this callable only. It increments each time a compensated subscription attempt is canceled and is folded into the Stripe idempotency key, so a retry after a real cancellation does not replay the canceled subscription's cached response. Clients never read or write it.

## Creating a group: `createGroupWithSubscription` replay safety

Code: `src/utils/groupCreationAttempt.ts` (lease), `groupCreationStripe.ts`, `groupCreationWrites.ts`, `groupCreationRace.ts`, and `src/triggers/pubsub/scheduledGroupCreationCleanup.ts`. Reservations live in `groupCreationAttempts/{groupId}`, which the rules deny to every client.

- **Attempt ID.** The app (`mobile/src/screens/homegroup/createGroup/useCreateGroupSubmit.ts`) sends an `attemptId`, persisted per user until its group exists. The group ID is derived from (uid, attemptId). Calls without `attemptId` (older app builds) skip everything below.
- **Lease.** Before any Stripe call, the call takes a lease on the reservation (`LEASE_MS` = 180 s). A second call gets `aborted` while the lease is live, or resumes it once stale and reuses the Stripe customer and subscription recorded on it.
- **Fenced save.** The group is saved in a transaction that requires `leaseId` to still be the caller's. A call that outlived its lease cannot save; it cancels only the Stripe objects not recorded for the call that took over.
- **Renew, then mutate.** Every Stripe cancel or delete on an attempt renews the lease first (a retried cancel renews before each try) and yields if the lease was taken over. If the lease check itself errors, the call makes no Stripe change, ends its lease and returns `unavailable`.
- **Invariant.** A call records its customer before creating any subscription, and a reservation that records a customer is kept until someone deletes that customer (which cancels any subscription on it). So a resume or the cleanup can settle whatever a stopped call left.
- **Resume.** A resume deletes the previously recorded customer before recording its own, and stops retryably if that delete fails.
- **Failure.** A failing call ends its lease at once (`leaseAt` set to the epoch) but keeps `activeAt`, so the cleanup's hour runs from its last activity.
- **Cleanup.** `scheduledGroupCreationCleanup` (hourly) settles reservations in `pending` or `cleaning` with no activity for over an hour (`ABANDONED_AFTER_MS`), no group and no live lease. It marks them `cleaning` and renews its own lease before each Stripe change. A retry that resumes a `cleaning` reservation starts over without reusing the recorded IDs, but keeps their record and the `cleaning` status until it records a subscription of its own.
- **TTL.** Completed reservations carry `expireAt` (+30 days, `COMPLETED_TTL_MS`) for a Firestore TTL policy.

## Webhooks

- `src/http/stripeWebhook.ts` exports `stripeWebhook` (platform account: subscriptions, checkout) and `stripeConnectWebhook` (connected accounts: group donations). Both verify the Stripe signature.
- Events whose `livemode` differs from the secret key's mode are acknowledged and ignored.
- `claimStripeEvent` (`src/utils/stripeEventLock.ts`) locks `processed_stripe_events/{eventId}` so a redelivered event is processed once. "In progress" answers non-2xx on purpose, so Stripe retries later.
- Endpoint setup and the Stripe CLI: `homegroups/docs/operations/stripe-webhook-setup.md`.

## Disabled: `onGroupAdminUpdate`

The trigger is commented out in `src/index.ts`. It created an incomplete Stripe subscription with no payment method whenever an admin was added, filling Stripe with orphans and bypassing checkout; its member sync is already done by `onMemberWrite`. If admin sync alone is ever needed, write a new trigger with no Stripe calls.
