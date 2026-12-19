# Cloud Functions

This directory contains the Firebase Cloud Functions backend for Regroup. Loaded by Claude Code automatically when working inside `functions/`. See `../CLAUDE.md` for project-wide rules (including Stripe and PII policy).

## Commands

```bash
npm run lint                    # ESLint + typescript-eslint, type-aware (eslint.config.mjs; replaced tslint, #113). Errors fail it; warnings don't
npm run serve                   # Build + legacy `firebase serve --only functions`
npm run preflight:billing       # Billing preflight (also the firebase.json predeploy hook); refuses a deploy when neither functions/.env nor functions/.env.<project> exists, and a production deploy whose functions/.env.phoenix-cleanhouse differs from ../scripts/stripe-prices.env (rerun env:write)
npm run env:write -- --project phoenix-cleanhouse    # Writes the gitignored functions/.env.phoenix-cleanhouse from ../scripts/stripe-prices.env
npm run stripe:verify-live -- --project phoenix-cleanhouse   # Read-only: the latest STRIPE_SECRET_KEY is Regroup's account and every tier price is live at the right amount
npm run stripe:listen           # Forward Stripe events to local stripeEvents + handleStripeConnectWebhook
npm run deploy                  # Only `firebase deploy --only functions`: NO build, so it ships lib/ as it is (stale or missing). Don't use it to deploy
npm run deploy:batched -- --project <id>   # Batched fallback for deploy quotas only; builds first, refuses without --project
```

**Deploy** from `regroup/`, building first: `npm --prefix functions ci && npm --prefix functions run env:write -- --project phoenix-cleanhouse && npm --prefix functions run stripe:verify-live -- --project phoenix-cleanhouse && npm --prefix functions run build && firebase deploy --only functions`. The deploy config lives only in the gitignored `functions/.env.<project>`, so a clean worktree has none until `env:write` writes it, and the preflight refuses the deploy without it. `regroup/firebase.json`'s `functions.ignore` keeps `*.local`, `service-key.json`, `.claude/` session files and `coverage/` out of the upload. `package.json` `main` is `lib/index.js`, and the `functions.predeploy` hooks in `regroup/firebase.json` run `scripts/preflight-billing.js` and `scripts/preflight-demo-account.js` (see "Demo account"), never the TypeScript build.

**One-time IAM, per project, before documents can open:** `getDocumentLink` signs a v4 URL with no private key, through the IAM Credentials `signBlob` API, so the functions' runtime account (`<project number>-compute@developer.gserviceaccount.com`) needs `roles/iam.serviceAccountTokenCreator` on itself. Editor doesn't include it. Without it every call fails as `internal` and the app shows "Couldn't open the document". Grant it with `gcloud iam service-accounts add-iam-policy-binding <number>-compute@developer.gserviceaccount.com --member=serviceAccount:<number>-compute@developer.gserviceaccount.com --role=roles/iam.serviceAccountTokenCreator --project <project>`, and keep `iamcredentials.googleapis.com` enabled. Check with `gcloud iam service-accounts get-iam-policy <number>-compute@developer.gserviceaccount.com --project <project>`. On 2026-11-14 `regroup-e2e` had the API enabled but no grant.

**Migration scripts** (each runs `npm run build` first; dry-run is the default, `--apply` writes for the cents migrations):

Scripts that import `scripts/scriptBootstrap.ts` (every `backfill:*`, `migrate:*` except `migrate:dry-run`/`migrate:run`, `rent:reverse:*`, `report:ghost-guests`, `roles:promote-manager`, `switch:set`) get their target from it (`scripts/scriptTarget.ts`): production `phoenix-cleanhouse` by default, the emulator with `FIRESTORE_EMULATOR_HOST`, or staging with `REGROUP_SCRIPT_TARGET=regroup-e2e`. Refused before anything initializes: any other or empty value, a near-miss name (`REGROUP_SCRIPTS_TARGET`, `SCRIPT_TARGET`, …), the variable with an emulator host, and in production a `GOOGLE_APPLICATION_CREDENTIALS` service account for another project. Staging never reads `service-key.json`; its credential (`GOOGLE_APPLICATION_CREDENTIALS`, else gcloud's application-default file) must be gcloud user credentials or a `regroup-e2e` service account, and the log names it. Use `$HOME`, not `~`, in the path: `REGROUP_SCRIPT_TARGET=regroup-e2e GOOGLE_APPLICATION_CREDENTIALS=$HOME/.config/regroup-e2e/service-account.json npm run backfill:house-listings:dry-run`. `migrate:dry-run`/`migrate:run` (`migrateGuestWeeks.ts`) don't use the bootstrap and fail to start without an initialized app; `legacy:cancel`, `stripe:verify-live` and `env:write` act on the Stripe key or `--project` they are given and ignore `REGROUP_SCRIPT_TARGET`.

```bash
npm run migrate:dry-run         # Dry-run guest weeks migration
npm run migrate:run             # Apply guest weeks migration
npm run migrate:house-sub:dry-run
npm run migrate:house-sub:run
npm run migrate:payment-cents:dry-run   # / :apply
npm run migrate:balance-cents:dry-run   # / :apply
npm run demo:mark-account [-- --uid U] [-- --apply]   # Owner, once per project: set the demo account's `demo: true` claim and record it in config/demoAccount (dry run default)
npm run backfill:week-summaries:dry-run -- --from YYYY-MM-DD --to YYYY-MM-DD [--house <id>]   # / :apply
npm run backfill:dispute-identity:dry-run [-- --house <id>]   # then :apply — stamp/re-stamp residentUid, log older decisions (reopen needs them), seed house-disputes. Combined #141/#145 deploy order (regroup/CLAUDE.md): #145 step 0 and backfills → functions (build first) → the MERGED ruleset immediately after → this, at least 10 minutes later, with `-- --verify-stamps` (cutoff = run start; re-derives pre-rules stamps; flags differing ones on disputed activities, exit 3) → #145's remaining steps → app
npm run report:ghost-guests     # Read-only: guest docs with no house claim (ids only); needs both emulator hosts to rehearse
npm run weekly:summaries -- --at <ISO time in the week>   # dry run, then add --apply: fill a week the weeklyTransfers run missed (idle weeks' all-zero summaries)
npm run backfill:house-listings:dry-run   # then :apply — write house-listings for existing houses (after the functions deploy; it also drops past-due houses whose guest grace ended)
```

Jest config is the `jest` key in `package.json` (no `jest.config.js`). Firestore rules tests live in `../mobile/firebase/__tests__/`, not here.

> **Node ≥ 23 gotcha:** the firebase-admin → jsonwebtoken → jwa chain loads `buffer-equal-constant-time`, which crashes on Node ≥ 23 (SlowBuffer removed; no upstream fix exists). Jest maps it to `test-shims/buffer-equal-constant-time.js` so `npm test` works on any Node; deployed runtime is Node 22 (`engines`). Non-Jest local scripts that load firebase-admin auth still need Node ≤ 22.

## Architecture

Read `src/` for the layout. What the tree doesn't tell you:

- `init.ts` (Admin SDK initialization) must be imported first. `index.ts` re-exports every function;
  `webhooks/stripeWebhook.ts` exports `stripeWebhook`, deployed as `stripeEvents`, and
  `handleStripeConnectWebhook`.
- `rent/chargeResident` is the only writer that adds rent to `rentOwed`. Payments, refunds and disputes adjust it in `webhooks/`, and `rent/linkIntakeRecord.ts` and `scripts/reverseRentCharges.ts` write it too.
- Every callable is classified as refusing or allowing a demo account in `__tests__/callable/demoAccountGuard.test.ts`; most that change state or cost money start with `refuseDemoAccount` (`util/demoAccount.ts`). See "Demo account (S5)".
- The Angular SSR function `ssr` is not here: it's in the separate `web` functions codebase
  (`regroup/web/functions/src/index.ts`). `http/universal.ts` is only a health check (`/health`, `/healthz`).
- `http/stripeConnect.ts`: `stripeConnectReauth` issues a fresh AccountLink only for an opaque single-use
  one-hour token that `connectStripeAccount` gave a house admin (`util/connectRefreshTokens.ts`, S12), never
  for a raw account id. `stripeConnectReturn` is a read-only status page and writes nothing.
- `scheduled/index.ts` `weeklyTransfers` moves no money, despite its name: it recomputes every active
  resident's week summary in the house's zone, so an idle week exists as all zeros (phase advancement and the
  history chart rely on it). `warmWebsite` logs only and makes no outbound call.
- `callable/meetings.ts` is 12-step meetings, not house meetings.
- `scripts/` holds one-off migrations; they are not deployed as functions.

## Domain Rules

### Rent charges

Oxford houses are never charged this way: their dues are the members' equal expense share (`ees-records`), and `rentSettingsOf` and the rules keep price charging off there. When a house's charging turned on lives in server-only `rentHouseStates/{houseId}`, never on the house doc. Its writer is `onHouseRentSettingsWrite` (`triggers/firestore/houseRentSettings.ts`, retried): on a change to `rentFrequency`, `monthlyRent`, `weeklyRent`, `timezone` or `houseType` it stamps the house-local start day when charging turns on and clears it when charging turns off, deciding from the current house doc so redelivered or out-of-order events converge. `src/rent/chargeResident.ts` is the only writer that adds rent to `rentOwed` (hourly `rentCharges` job, `onGuestWrite`, catch-up). Records live in server-only `rentAccounts` / `rentCharges`; a charge's `guestUserId` is the record's account when charged, and `onGuestLinkedRestamp` fills an empty one when the record later links to an account (`rent/chargeAccountStamp.ts`, never moving a set one). The rules let managers and owners (rank >= 2) and the charged resident read them, as payments. Stop switch: set `config/rentCharges.paused = true` (stops every charge without a deploy); `npm run rent:reverse:dry-run -- --house=ID` / `rent:reverse:apply` reverses by record and refuses unless paused or the house's charging is off. A reversal frees those days to be charged again, so un-pausing (or turning the house's charging back on) re-charges them unless the cause is fixed first.

Sales-open switch: `config/sales.open` (`util/salesSwitch.ts`) decides whether new tier subscriptions can start. Missing, non-boolean or unreadable means closed. `createOperatorSubscription` and the create branch of `reactivateOperatorSubscription` (`canceled` or `incomplete_expired`) read it on every call and refuse while it's closed; `getTierCatalog` reports it as `salesOpen` (cached 60s) with `trialDays`. Closed in production from the backend deploy until launch step 10.5; open on staging and the emulators (the payment suite's `globalSetup` opens it). Set it with `npm run switch:set`.

Minimum app version: `config/app.minVersion.{ios,android}` (`x.y` or `x.y.z`), served by the public `getAppConfig`. An app build older than its platform's value shows the update screen; anything missing, malformed or unreadable lets everyone in. Change it without a deploy: `npm run switch:set -- --switch=minVersion --platform=ios --value=1.54` (dry run; add `--apply` to write), and `--value=none` removes it. Callers see a change within 60 s (per-instance cache; the emulator doesn't cache). Set it only once that version is downloadable in that store (launch step 10.6), or nobody on that platform can get in; lowering it or `none` lets them straight back in.

### Stripe amounts

All Stripe amounts are in **US cents** (integers). `50000` = $500.00. Convert only at the UI boundary — never inside function logic.

### Rent refunds and disputes

Rent is a destination charge with `application_fee_amount`, so a refund or a dispute debits the PLATFORM. `webhooks/transferReversals.ts` takes the house's share back from its transfer (`webhooks/houseShare.ts`: the rent less `metadata.platformMarginCents`), as a running total, once per refund id or dispute id. App refunds (`refundRentPayment`) never set `reverse_transfer` or `refund_application_fee`: the webhook makes the reversal, so app and Dashboard refunds follow one policy. A refund that fails after it was made (`refund.failed`, or `refund.updated` / `charge.refund.updated` failed or canceled; the webhook endpoint must list `refund.updated`, which Stripe sends for every refund, as `charge.refund.updated` is deprecated) is undone by `webhooks/refundFailure.ts`: the house is owed a payback, kept in server-only `refundPaybacks/{refundId}` and retried hourly; the rent balance is reconciled; the owners get one push. Disputes (`webhooks/paymentDisputeEvents.ts`) act on the dispute as `disputes.retrieve` returns it now, never on the event payload. The evidence (`src/disputes/`) is the neutral rent ledger only, and auto-respond is OFF on the live account. **Before changing any of this, read the full text in `.claude/rules/regroup-refunds-disputes.md`** (moved there word for word): idempotency keys, claims and retries, push copy, how disputes and refunds share the rent cap, evidence submission timing, and the test-mode confirmations (RENT-060, -061, -063, -064). It loads automatically when Claude opens refund, dispute, webhook or payment e2e files.

### Bundle discounts (dormant)

`api/stripe.ts` (`getBundleCoupon`, `applyBundleDiscountToSubscription`, `removeBundleDiscount`) is legacy per-house code and never fires: the `applyBundleDiscount` callable early-returns for any sub carrying a `tier`, and every surviving sub is a tier sub. Do not wire it to tiers without a pricing decision (tier level already prices multi-property; pricing gate P-6). Coupons exist in Stripe test mode only.

### Tier capabilities (value ladder, P-7/P-8)

Each tier in `SUBSCRIPTION_TIERS` carries a `features` map
(`automatedRentCollection`, `multiProperty`, `complianceExport`, `analytics`,
`whiteLabel`) expressing the value ladder. Gate features at their real call site
with `tierAllows(houseType, tier, featureKey)` (`util/tierPricing.ts`) — **compose
with the `maxResidents`/`maxProperties` caps, don't replace them**. Currently
enforced: `multiProperty` in `updateSubscriptionHouses` (capability-specific error
before the numeric cap); `complianceExport` in the `complianceExport` callable
(`callable/compliance.ts`, RG-SPEC-09 — returns `upgrade_required` when the tier
lacks it, else a real court/drug-court export of drug tests + meeting attendance,
issue #31: `format: "csv"` (default; returns `csv`) or `"pdf"` (returns `pdfBase64`)); and `analytics` in the `rentRoiMetrics` callable
(`callable/analytics.ts`, RG-TRACK — returns `upgrade_required` else rent-collection
ROI metrics, issue #32). The remaining flags (`automatedRentCollection`,
`whiteLabel`) are defined value-ladder labels; do not gate a capability that has no
real feature behind it.

**Read-only money/PHI note:** both `complianceExport` and `rentRoiMetrics` are
read-only and log only ids + aggregate counts (never names, test results, or
amounts per resident). `payments` docs store `amount` in integer **cents**
(`handlePaymentIntentSucceeded` writes `paymentIntent.amount` as is; its
`amountDollars` is only for notification copy), the same unit as
`guests.rentOwed`; `rentRoiMetrics` sums it without converting. `rentRoiMetrics` returns `collectedGrossCents`, `refundedCents`,
`collectedNetCents` (gross − refunds), `outstandingCents`, `overdueResidentCount`,
and `onTimeRatePct`/`duePaymentCount`. Refunds are recorded by the
`charge.refunded` webhook handler as `payments.refundedAmountCents` (cents);
on-time uses `payments.dueDate`, the guest's `rentDueDate` captured at charge time
in `handlePaymentIntentSucceeded` (an approximation — no per-charge schedule
history). `hoursSavedEstimate` (#32) credits `MINUTES_SAVED_PER_STRIPE_COLLECTION` (10) minutes per windowed payment with a `stripePaymentIntentId` (autopay or the resident's own Stripe payment; manual records have none), with `automatedCollectionCount`; it is labelled an estimate in `caveats`. The phone's Payment Dashboard shows it in `RentRoiCard` (the owner and money staff, i.e. managers, as `listHousePayments` admits; plan-gated). On-time compares the house-local payment day with `dueDate`.

Oxford Network has `availableForSale: false` (P-8) — `isTierAvailableForSale()`
blocks it in `createOperatorSubscription` checkout while keeping the tier defined.
Absent flag ⇒ sellable.

### Server-side entitlement gate (paywall)

`util/entitlement.ts` (`enforceHouseEntitlement`) is the only server-side paywall. `active`/`trialing` grant, `past_due` grants until `guestGraceEndsAt` (the first failed invoice's `finalized_at` + 7 days, `util/grace.ts`: kept across retries and late delivery, anchored only to an invoice that is still open, cleared once Stripe says the subscription is live and when it goes `canceled` or `unpaid`), and `canceled`/`unpaid`/unknown statuses deny. Phase A: an absent `subscriptionStatus` is still **granted** and logs `entitlement.absent_status`. The kill switch `paywall/config.enabled` fails closed. Gated: `castOxfordVote`, `setOxfordEnabled`, `createInvitation` and claim grants. Payments (refunds and dispute evidence from the app included), claim revocations, `redeemInvitation`, the billing escape hatches and reads are deliberately ungated. Don't "fix" them. The full ladder, the reasons and the testing trap are in `.claude/rules/regroup-paywall.md`, which loads automatically when you work in `regroup/functions/src/`.

The house's initial `subscriptionStatus` comes from the operator's status: `createHouses` writes it in its transaction, and `setHouseSubscriptionStatusOnCreate` (`triggers/firestore/index.ts`, on every `houses/{houseId}` create) re-derives it from `users/{superAdminId || ownerId}.subscriptionMetadata.status`. An unrecognised or missing operator status is stamped `canceled` (deny) and logged as `house.created_without_subscription`.

### Callable contracts

Each callable's input, its refusal codes and `details.reason` values, the locks and idempotency keys, and the 3-D Secure steps, are moved word for word to **`.claude/rules/regroup-callable-contracts.md`**. It covers `createOperatorSubscription`, `reactivateOperatorSubscription`, `updateSubscriptionGuests`/`Houses`, `createPaymentIntent`, `connectStripeAccount`/`stripeConnectReauth`, `sendContactEmail`, `list`/`attachPaymentDisputeEvidence`, `refundRentPayment`, `listPayments`/`listHousePayments`, `getTierCatalog`, `getAppConfig`, `deleteAccount`, `findMeetings`/`userIsAtMeeting` and `finishOperatorSetup`. It loads automatically for `callable/`, `api/` and the mobile, web and portal code that calls them. In brief:
- Checkout reads the STORED user record through `claimCheckout` (`util/checkoutGuard.ts`), never the client's `subscriptionMetadata`, and holds a 2-minute lock (`subscriptionMetadata.checkoutStartedAt`).
- A Stripe refusal reaches the client as `failed-precondition` with our own message, never Stripe's.
- `createPaymentIntent` needs the house's Connect account `active` and an amount no more than what is owed.
- `getTierCatalog`, `getAppConfig` and `stripeConnectReauth` are unauthenticated by design.
- The meeting callables allow 60 calls an hour per account (`util/rateLimit.ts`).
- `deleteAccount` needs a sign-in less than 300 s old.

### Invitations, admission tickets and house tiers

Authority comes from the server-only `house-roles/{houseId}_{uid}` records plus the account's LIVE claims, never from `houses.ownerId` or the caller's token; the exception is payments authority (`util/houseAuth.ts`, `callable/payments.ts`), which still reads `ownerId`, `adminId`, `adminIds` and `superAdminIds`. The tiers are owner > manager > peer leader > resident, and each grants only below itself. The owner is the record with `primary: true`; a house without one fails closed, and only the primary owner may grant owner. Every custom-claims write goes through `setUserClaims` (`util/userClaims.ts`), which stamps `claims-updates/{uid}`; grants write the record before the claims, and revokes re-derive the record. Invitation tokens travel in the link's fragment and are never logged.

**The full rules are moved word for word to `.claude/rules/regroup-house-roles-invitations.md`.** They cover records, tier sources, grants, ranks, invitations, `peekInvitation`, the invitation link format, the operator welcome email, admission tickets, departures, the rules' read limit on guest batches, stale tokens (S5), "Not moved to records", the #141 + #145 **Deploy order** (steps 0 to 5b, and "Between step 3 and step 5b") and the open `email_verified` question ("Future consideration"). The file loads automatically for the role, invitation, guest-trigger and Firestore rules files.

### Demo account (S5)

The shared App Review login (`demo_user@appdemo.net`; the app's Demo link signs in with its password, so anyone can). `util/demoAccount.ts` identifies it by the server-set custom claim `demo: true` only, which its holder cannot change, never by its email, which anyone signed in as it can change (owner decision 2026-11-27). The Firestore rules (`isDemoAccount()`, which scopes its house roles to `isDemoHouse` houses) and the Storage rules (`notDemo()`, no upload or delete anywhere) check the same claim. **Deploy order: run `npm run demo:mark-account` in the project BEFORE the functions and rules that read the claim; until then the account is not treated as the demo anywhere server-side, so both deploys refuse to run.** `regroup/scripts/preflight-demo-account.js` is a predeploy hook of the functions deploy (`regroup/firebase.json`) and of the Firestore and Storage rules deploys (`mobile/firebase/firebase.json`): with the deployer's own credentials it reads `config/demoAccount` and the named account's live claims, and blocks unless that account holds `demo: true`; any failure blocks (fail-closed). A project with no demo account (staging) can skip it only by naming itself in `DEMO_ACCOUNT_GATE_SKIP_PROJECT`; `phoenix-cleanhouse` never can; `demo-*` emulator projects pass. **Run the mark script's dry run first and check the uid it prints is the App Review account**: it finds the account by the demo email, and if someone changed that email and another account took it, the email finds that account; then apply with `--uid`. Once `config/demoAccount` names an account, the mark refuses a different account found by the email (pass `--uid` to change it), and lookup errors other than a missing account are thrown, not reported as missing. The mark records no password baseline: the password was public and unguarded before it, so the first restore after the functions deploy resets the password and signs App Review out once, then records the baseline. Re-run it after the functions deploy (idempotent; the next restore resets the password again): until then the old functions drop unknown claims on any claims change. `deleteAccount` alone also refuses the demo email without the claim (a deletion can't be undone). Keep `isDemoAccount()` in firestore.rules to its `'demo' in token && token.demo == true` shape: it runs inside every house-role check, and `token.get()` or an email fallback pushes the guest rules past the 1000-expression limit (`guestShadow.rules.test.ts`). Every claims rewrite keeps the claim (`util/claims.ts` parseCurrentClaims).

- **Callables:** `refuseDemoAccount(request.auth)` is the first line of the 27 that change state or cost money (claims, invitations, houses, Oxford votes, Stripe and subscriptions, emails, `verifyUserEmail`): `permission-denied`, "This functionality is disabled in demo mode." (the app's popover wording). `deleteAccount` refuses it with its own message. Reads stay open. `__tests__/callable/demoAccountGuard.test.ts` classifies every callable; a new callable fails it until it is listed as refused or allowed.
- **Its sign-in:** Firebase Auth cannot refuse an email, password, provider, phone or second-factor change for one account. `restoreDemoAccount` (scheduled every 10 minutes, `util/demoAccountState.ts`) reads `config/demoAccount` (`uid`, `tokensValidAfter`, and the `claims` to recreate it with, written by the mark script). A deleted account is recreated at the same uid with those claims plus `demo: true`. Otherwise, when the email differs, `tokensValidAfterTime` moved (Auth bumps it on every password change) or no baseline is recorded yet, the password provider is gone, a provider other than the password is linked, a phone number is set or a second factor is enrolled, it puts back the email and the public password (`DEMO_ACCOUNT_PASSWORD`, equal to the app's), unlinks the other providers (the phone through `phoneNumber: null`), clears the second factors, revokes the account's refresh tokens and records the new time; an account that took the freed demo email is moved to a parking address, disabled and signed out first. It re-adds a missing claim. While the account is intact it writes nothing; until the mark script has run it does nothing. The rules refuse the demo account changing `users/{uid}.email`. The app refuses a password reset for the demo email, but that is client-only: anyone can call Auth directly, and the restore is the backstop. Its window: up to 10 minutes to the next run, plus up to an hour in which an ID token issued before the revoke stays valid (the rules and callables read the claim from it; inherent to Firebase Auth). **To remove the demo account on purpose, delete `config/demoAccount` first**, or the restore recreates it within 10 minutes, with the claims recorded when it was marked (re-run the mark script after changing its roles, so a recreate restores the current ones). Logs ids and booleans only.

### Webhook security

`webhooks/stripeWebhook.ts` uses Stripe signature verification (`stripe.webhooks.constructEvent`). Never process a webhook payload without verifying the signature first.

Subscription events (`customer.subscription.created`/`updated`) re-read the subscription from Stripe and write that state, not the payload's, to the `subscriptions` doc, the operator's houses and `users/{uid}.subscriptionMetadata.status` (`webhooks/subscriptionState.ts`), so a late or out-of-order event can't move it backwards. `cancelling` there means set to cancel at period end. A subscription with no `subscriptions` doc is skipped before any Stripe call.

Subscription events `stripeEvents` handles: `customer.subscription.created`/`updated`/`deleted`/`trial_will_end`, `invoice.payment_succeeded`/`payment_failed`/`payment_action_required`. The live endpoint's event list must include every one. `trial_will_end` and `payment_action_required` only push to the operator (`webhooks/subscriptionNotices.ts`). A subscription whose metadata has `regroup_launch_cancel: "true"` is canceled everywhere with no push: those are the launch cancellations of the legacy subscriptions (`legacy:cancel`, go-live runbook C7b), whose subscribers are all outdated, inactive or test accounts (owner, 2026-11-27), so no notice goes out. `legacy:cancel` refuses, before listing anything, a key whose own account (`GET /v1/account`) isn't Regroup's `acct_1GfryQKsstp3aqoP` (it reuses `stripe:verify-live`'s `EXPECTED_ACCOUNT`), and a failed account lookup.

### Cross-product access (meetings, referrals)

Never add direct Firestore cross-queries to another product's database — route through recovery-api with service-key auth (`X-Service-Key`/`X-App-Id`/`X-User-Uid`). Firebase Auth ID tokens are project-scoped, so recovery-api (`recovery-platform`) cannot verify a `phoenix-cleanhouse` end-user token — cross-product calls are server-to-server, not end-user. (The former `callable/homegroups.ts` attendance bridge was removed as dead code — zero callers; regroup tracks attendance natively. Meeting **discovery** is being consolidated into recovery-api: see `docs/launch-readiness/recovery-api-meetings-stabilization-plan.md`.)

### Error reporting (Sentry, S11)

Off unless `SENTRY_DSN` is set (plain `process.env`, from `scripts/stripe-prices.env` through `env:write`; not a param, so a deploy never prompts) and always off in the emulator and under Jest (`sentryInitOptions` in `util/sentry/reporting.ts`; `init.ts` calls `initErrorReporting()`). Owner setup: `../docs/operations/environment-and-secrets.md` ("Sentry").

- **Define every trigger from `util/sentry/https|scheduler|firestore`, never from `firebase-functions/v2/*`.** Those modules re-export firebase-functions with `onCall`, `onRequest`, `onSchedule` and `onDocument*` wrapped (`wrapTriggerFactory`): an error that escapes the handler is reported, flushed (at most 2 s, before the response, since the instance freezes after it) and rethrown unchanged, so responses, retries and logs are as before. `__tests__/util/sentryWiring.test.ts` fails on a direct import. Callables report only server faults (`internal`, `unknown`, `unavailable`, `data-loss`, `deadline-exceeded`, `unimplemented`, and any non-`HttpsError`), not their deliberate refusals. HTTP handlers keep their sync/async shape.
- A handler that catches an error and answers with it is not reported unless it calls `reportError(err, tags)` itself, as the two Stripe webhooks do for their 500s and permanent failures. Tags must be non-personal (`SENTRY_TAG_KEYS`; any other key is dropped).
- **Privacy:** `util/sentry/scrub.ts` rebuilds every event from an allowlist (type, redacted message, stack location, environment, allowed tags, runtime); user, request, breadcrumbs, extras, contexts and local variables never leave. The SDK is `@sentry/node-core/light` 10.77.1 (pinned; no OpenTelemetry) with `defaultIntegrations: false`, so nothing instruments http, console or fetch. No `contextLines` (source lines can hold literals). The same `scrub.ts` is copied into `../web/functions/src/sentryScrub.ts`, `../web/src/app/sentry/scrub.ts` and `../mobile/src/config/sentryScrub.ts` (S15); `__tests__/util/sentryScrub.test.ts` runs against all four, so change all four together.
- `@sentry/node-core/light` is a package-exports subpath, which this package's `moduleResolution` can't see; `tsconfig.json` `paths` maps its types, and Node resolves it at runtime.

### Secrets

Service key lives in `service-key.json` (gitignored). Download from Firebase Console under `phoenix-cleanhouse`. Functions read secrets via environment config, not hardcoded values. How to set, rotate and check every env var and secret: `../docs/operations/environment-and-secrets.md`.

The `defineSecret` set (`config.ts`) is nine secrets: `STRIPE_SECRET_KEY`, `STRIPE_CLIENT_ID`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_TEST_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `STRIPE_CONNECT_TEST_WEBHOOK_SECRET`, `SENDGRID_API_KEY`, `RECOVERY_PLATFORM_API_KEY` and `GOOGLE_MAPS_API_KEY`. Plain `process.env` config is templated in `functions/.env.example`; `scripts/preflight-billing.js` (`CONFIG_REQUIRED`) hard-requires `STRIPE_API_VERSION`, the 12 tier price ids (`STRIPE_PRICE_TRAD_*` / `STRIPE_PRICE_OXFORD_*`, monthly and `_ANNUAL`) and `CONNECT_BASE_URL` (`util/connectUrls.ts` throws without it, so no house can connect a bank account). `TIER_BILLING_ENABLED`, `RECOVERY_API_BASE_URL` and `WEB_BASE_URL` (invitation links, optional) are read too. The setup runbook (`docs/launch-readiness/billing-go-live-runbook.md`) does set `STRIPE_CONNECT_WEBHOOK_SECRET`.

The legacy `STRIPE_HOUSE_PRICE_ID` / `STRIPE_GUEST_PRICE_ID` / `STRIPE_OXFORD_PRICE_ID` are still read at module load in `api/stripe.ts` (`planIds`, `HOUSE_PRICE_ID`, `OXFORD_PRICE_ID`), but only legacy two-item code uses them: `createSubscription` / `initializeSubscription` (behind `createOperatorSubscription`'s unreachable legacy block), and the tier-less branch of `reactivateSubscription` with `createItemsFromMetadata` (the callable refuses tier-less records first). Preflight no longer requires them, so in a tier-only deploy they are undefined.

**One Stripe API version pin.** `util/stripe.ts` and `api/stripe.ts` both import `STRIPE_API_VERSION` from `util/stripeApiVersion.ts`: the pinned `2026-01-28.clover`, overridden for every client when `STRIPE_API_VERSION` is set (an empty value counts as unset). Preflight compares the deployed value with the pin. The pin governs outbound calls only; webhook payload shape follows the endpoint's API version in the Stripe Dashboard.

**Stripe API `2026-01-28.clover`:** the period end is on the subscription item (`items.data[n].current_period_end`), not the subscription; `billing_cycle_anchor` is the cycle's start.

**Tier keys differ per catalog:** traditional `starter`/`professional`/`enterprise`, Oxford `standard`/`plus`/`network`. No key is in both. Owner decision (2026-11-10, #225): the plan chosen at checkout sets the house type. `createHouses` writes the plan's `houseType` (never the client's), and `setOxfordEnabled` refuses a switch; changing it means a new subscription. `tierForPriceId` (`util/tierPricing.ts`) maps a Stripe price back to its tier.

### Firestore gotchas

These are moved word for word to **`.claude/rules/regroup-firestore-gotchas.md`**, which loads automatically for triggers, houses, activities, users, admins, push code, subscription writes and the Firestore rules:
- **House owner fields**: find an operator's houses by `ownerId`. `adminIds` and `superAdminIds` hold admin-record ids, not uids. Address staff only through `houseStaffRecipients`.
- **Push tap targets**: build every push with `pushMessage` (`util/pushMessage.ts`) and a `screen` from `util/pushTarget.ts`.
- **House listings are the public face of a house**: `house-listings/{houseId}` holds an allowlist of fields, so adding one is a privacy decision.
- **admins records copy the user's name and phone**: through `onUserAdminProfileSync`.
- **One account per push token (M8)**: through `onUserPushTokenClaim`.
- **Deleted houses leave a tombstone**: `houseTombstones/{houseId}`.
- **Write only the `subscriptionMetadata` fields you change**: use `changeSubscriptionHouses` or `setSubscriptionStatus`, or write dotted fields in a transaction. Writing the whole object from a stale copy erases the checkout lock.
- **week-summaries are server-owned**: `onActivityWritten` recomputes them, along with the dispute list, the archive and the decision log. Never add client-side summary writes. The recompute has known limits (only activity writes trigger it; house moves exclude history; residents choose dates on create), and `backfill:week-summaries` must be re-run once old builds are retired.

**Indexes are NOT deployed by `deploy:rules`.** `regroup/mobile/firebase/firestore.indexes.json` is the source of truth (wired via `mobile/firebase/firebase.json`); `mobile`'s `deploy:rules` is only `--only firestore:rules,storage`. Deploy indexes with `cd ../mobile && npm run deploy:indexes`. A `balance`→`rentOwed` rename in `6e67faf` (2026-06-01) left the committed index stale, and `scheduledRentCollection` threw `FAILED_PRECONDITION` on every single run for months while Cloud Scheduler went unwatched. After changing any composite query, run `deploy:indexes` and confirm the index reports READY.

Never key a document on a timestamp or counter — Firestore shards by key range, so sequential keys concentrate writes on one range instead of spreading them. Use `collection.doc()` auto-ids and keep the time in a `createdAt` field.

### Live reads (phoenix-cleanhouse)

The firebase MCP server can't query regroup. Read Firestore with ADC and the REST `runQuery` endpoint, and read Gen2 logs with `resource.type="cloud_run_revision"` and a **lowercased** `service_name` (about 30 days of retention). The commands are in `regroup/functions/docs/live-reads.md`.

### Test mocking

Shape a mocked doc the way its production writer writes it, and make query mocks match on field values. The webhook test once mocked houses with `adminIds: [uid]`, which hid #222, and the Oxford tests mocked a price for a tier that doesn't exist, which hid #225.

A `jest.mock(path, () => importedConstant)` factory that returns a value **imported** from a test helper throws `ReferenceError: Cannot access '<helper>_1' before initialization` — jest hoists the factory above the import, and it runs during the hoisted import of the module under test. Inline shared mock _values_ in each factory; only shared _behaviour_ survives extraction, because an arrow like `doc: (id) => store.doc(id)` reads the outer binding lazily at call time.
