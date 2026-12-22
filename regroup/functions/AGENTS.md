# regroup/functions

Regroup's backend: Firebase Cloud Functions (v2, TypeScript, Node 22) in the `default` codebase of
`phoenix-cleanhouse`, deployed from `regroup/` (`../firebase.json`). The Angular SSR function `ssr` is not here: it
is in the separate `web` codebase (`../web/functions/`). Product rules: `../AGENTS.md`.

## Commands

```bash
npm ci
npm run lint                  # ESLint + typescript-eslint, type-aware (eslint.config.mjs). Errors fail it; warnings don't
npx tsc --noEmit              # typecheck, as CI runs it
npm test                      # jest --runInBand; config is the `jest` key in package.json (no jest.config.js)
npx jest path/to/file.test.ts # one file
npm run build                 # tsc to lib/ (package.json main is lib/index.js)
npm run preflight:billing     # the predeploy check: deploy config and secrets present, prices match ../scripts/stripe-prices.env
npm run stripe:listen         # forward Stripe events to a local emulator's stripeEvents + handleStripeConnectWebhook (port 5001)
```

- Emulators: `../firebase.e2e.json` (repo-root `scripts/test-prep.sh`), `../firebase.payments.json` (`../e2e/AGENTS.md`).
- **Deploy** (production, owner approval): from `regroup/`,
  `npm --prefix functions ci && npm --prefix functions run env:write -- --project phoenix-cleanhouse && npm --prefix functions run stripe:verify-live -- --project phoenix-cleanhouse && npm --prefix functions run build && firebase deploy --only functions`.
  The predeploy hook doesn't build; `npm run deploy` here ships `lib/` as it is, so never use it. Details, the
  one-time IAM grant and ordering rules: `docs/deploy.md`.
- One-off scripts (`migrate:*`, `backfill:*`, `rent:reverse:*`, `switch:set`, `demo:mark-account`, …) default to
  **production**: `docs/scripts.md` for targets and the full list.

## Layout

- `src/init.ts` (Admin SDK init) must be imported first. `src/index.ts` re-exports every function; `webhooks/stripeWebhook.ts`
  exports `stripeWebhook`, deployed as `stripeEvents`, and `handleStripeConnectWebhook`.
- `callable/` (onCall), `http/`, `triggers/firestore/`, `scheduled/`, `webhooks/` (Stripe), `activities/`
  (`onActivityWritten` and its parts), `rent/`, `refunds/`, `disputes/` (Stripe dispute evidence),
  `accountDeletion/` (a resumable orchestrator), `util/`, `entities/`, `api/` (Stripe and recovery-api clients).
- `src/scripts/`: one-off migrations, never deployed. `src/__tests__/` mirrors `src/`. Rules and rules tests:
  `../mobile/firebase/`.

## Conventions and invariants

- **Money is integer US cents** (`50000` = $500.00) everywhere, including `payments.amount` and `guests.rentOwed`.
  Convert only at the UI boundary.
- `rent/chargeResident.ts` is the only writer that adds rent to `rentOwed`. Payments, refunds and disputes adjust it
  in `webhooks/`; `rent/linkIntakeRecord.ts` and `scripts/reverseRentCharges.ts` write it too.
- **New callable:** classify it in `__tests__/callable/demoAccountGuard.test.ts` (it fails until you do); if it
  changes state or costs money, start it with `refuseDemoAccount(request.auth)` (`util/demoAccount.ts`).
  The demo account is identified by its `demo: true` claim only: `docs/demo-account.md`.
- **New trigger:** import `onCall`/`onRequest`/`onSchedule`/`onDocument*` from `util/sentry/https|scheduler|firestore`,
  never `firebase-functions/v2/*` (`__tests__/util/sentryWiring.test.ts` fails otherwise). Sentry tags must be in
  `SENTRY_TAG_KEYS`. `util/sentry/scrub.ts` has three copies (web, web functions, mobile) tested together: change all
  four files together. `docs/error-reporting.md`.
- **Authority** comes from server-only `house-roles/{houseId}_{uid}` plus LIVE claims, never `houses.ownerId` or the
  caller's token (payments authority, `util/houseAuth.ts`, is the exception). Every custom-claims write goes through
  `setUserClaims` (`util/userClaims.ts`). Invitation tokens are never logged. Full rules:
  `.claude/rules/regroup-house-roles-invitations.md`.
- **Paywall:** `util/entitlement.ts` (`enforceHouseEntitlement`) is the only server-side gate. Payments, revocations,
  `redeemInvitation`, billing escape hatches and reads are deliberately ungated: don't "fix" them
  (`.claude/rules/regroup-paywall.md`).
- **Checkout** reads the stored user record (`util/checkoutGuard.ts`), never the client's `subscriptionMetadata`. A
  Stripe refusal reaches the client as `failed-precondition` with our own message. `getTierCatalog`, `getAppConfig`
  and `stripeConnectReauth` are unauthenticated by design. Per-callable inputs, refusal codes, locks and 3-D Secure:
  `.claude/rules/regroup-callable-contracts.md`.
- **Firestore writes** (full text in `.claude/rules/regroup-firestore-gotchas.md`): find an operator's houses by
  `ownerId` (`adminIds`/`superAdminIds` hold admin-record ids, not uids); address staff only through
  `houseStaffRecipients`; build every push with `pushMessage` and a `screen` from `util/pushTarget.ts` (the app's list
  must match); `house-listings` is an allowlist, so a new field is a privacy decision; write only the
  `subscriptionMetadata` fields you change (a whole-object write erases the checkout lock); week summaries are
  server-owned (never add client-side summary writes).
- **Webhooks:** verify the Stripe signature (`stripe.webhooks.constructEvent`) before touching a payload. Subscription
  events write Stripe's current state, not the payload's. Refunds and disputes: read
  `.claude/rules/regroup-refunds-disputes.md` before changing anything there.
- **Feature gates:** `tierAllows(houseType, tier, featureKey)` composes with the `maxResidents`/`maxProperties` caps,
  never replaces them; don't gate a flag with no real feature behind it. Tier keys differ per catalog, and the plan
  sets the house type. `docs/billing-and-rent.md`.
- **One Stripe API version pin:** import `STRIPE_API_VERSION` from `util/stripeApiVersion.ts`; never hardcode one.
- **Secrets:** `defineSecret` in `config.ts`, bound only on the functions that read them, read with `.value()` in
  the handler. Plain config is templated in `.env.example`. `../docs/operations/environment-and-secrets.md`.
- **Cross-product:** never query another product's Firestore. Go through recovery-api server-to-server
  (`api/recoveryApi.ts`, `X-Service-Key`/`X-App-Id`/`X-User-Uid`); recovery-api cannot verify a `phoenix-cleanhouse`
  ID token.
- Never key a document on a timestamp or counter (sequential keys hot-spot one range): use `doc()` auto-ids and a
  `createdAt` field.

## Gotchas

- **Indexes ship separately:** `../mobile/firebase/firestore.indexes.json`, deployed with
  `cd ../mobile && npm run deploy:indexes`, not by `deploy:rules`. A stale index once failed a scheduled job on every
  run for months. After changing a composite query, deploy indexes and confirm READY.
- **Node ≥ 23:** firebase-admin → jsonwebtoken → jwa loads `buffer-equal-constant-time`, which crashes there
  (SlowBuffer removed). Jest maps it to `test-shims/buffer-equal-constant-time.js`; non-Jest scripts that load
  firebase-admin auth still need Node ≤ 22.
- Misleading names: `scheduled/index.ts` `weeklyTransfers` moves no money (it recomputes every active resident's week
  summary, so idle weeks exist as zeros); `warmWebsite` only logs; `http/universal.ts` is a health check
  (`/health`, `/healthz`), not SSR; `callable/meetings.ts` is 12-step meetings, not house meetings.
- `stripeConnectReauth` issues an AccountLink only for a single-use one-hour token from `connectStripeAccount`
  (`util/connectRefreshTokens.ts`), never for a raw account id; `stripeConnectReturn` writes nothing.
- Legacy per-house billing code in `api/stripe.ts` is unreachable from checkout; don't wire it to tiers.
- `getDocumentLink` needs a one-time IAM grant per project, or every call fails as `internal` (`docs/deploy.md`).

### Test mocking

- Shape a mocked doc the way its production writer writes it, and make query mocks match on field values. A webhook
  test once mocked houses with `adminIds: [uid]`, which hid #222; the Oxford tests mocked a price for a tier that
  doesn't exist, which hid #225.
- A `jest.mock(path, () => importedConstant)` factory that returns a value **imported** from a test helper throws
  `ReferenceError: Cannot access '<helper>_1' before initialization`: jest hoists the factory above the import.
  Inline shared mock _values_ in each factory; only shared _behaviour_ survives extraction, because an arrow like
  `doc: (id) => store.doc(id)` reads the outer binding lazily at call time.

## Before you finish

- `npm run lint`, `npx tsc --noEmit`, `npm test`. CI job `regroup-functions` runs `npx tsc --noEmit` and
  `npm test -- --forceExit`; the pre-push hook runs `npm test` here.
- Changed a rule-relevant write or a field the rules check: run the rules suite from `../mobile`
  (`../mobile/firebase/AGENTS.md`).
- Changed a callable the phone or portal calls: the portal bundles mobile code, so also run `../portal` checks.
- Payment, subscription or webhook behaviour: the payment suite (`cd ../e2e && npm run test:payments -- <filter>`).

## Safety

- Every deploy, live write and production script run needs the owner's approval. Scripts default to production.
- `service-key.json` (gitignored) is the production key. `.secret.local` holds emulator secrets: list every bound
  secret in it, or the emulator reads the deployed value from Secret Manager with your credentials.
- Log ids and counts only: never names, contact details, test results, per-resident amounts or tokens.

## More detail

- `docs/deploy.md` before any deploy; `docs/scripts.md` before running a script; `docs/server-switches.md` for the
  sales, minimum-version, rent-stop and paywall switches; `docs/demo-account.md` for the App Review account.
- `docs/billing-and-rent.md`: subscriptions, tiers and features, rent charges, webhooks, config and secrets.
- `docs/error-reporting.md`: Sentry wiring. `docs/live-reads.md`: reading production Firestore and logs.
- `../docs/technical/activity-disputes.md`: dispute rules and the #141 + #145 deploy order.
- Repo-root `.claude/rules/`: `regroup-callable-contracts.md`, `regroup-firestore-gotchas.md`,
  `regroup-house-roles-invitations.md`, `regroup-paywall.md`, `regroup-refunds-disputes.md`.
