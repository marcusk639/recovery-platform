# Homegroups

Homegroups is the 12-step homegroup product: a React Native app (`mobile/`), Cloud Functions (`functions/`), a React web app (`web/`) and one-off data scripts (`scripts/`), all on one Firebase project. Each of those has its own `AGENTS.md`; read the one for the package you change.

## Commands

Run from `homegroups/`. The default project is production, so pass `--project` explicitly.

```bash
cd functions && npm run e2e:emulators                                      # emulator-only project; starts and seeds the suite
firebase deploy --only firestore:rules --project recovery-connect-cad4b     # PRODUCTION: confirm with the owner
firebase deploy --only firestore:indexes --project recovery-connect-cad4b   # PRODUCTION: indexes deploy separately from rules
firebase deploy --only storage --project recovery-connect-cad4b             # PRODUCTION
```

- The e2e suite uses `firebase.e2e.json` and project `demo-homegroups-e2e`; do not start it with the production project. It binds Auth :9099, Functions :5001, Firestore :8080, Storage :9199 and UI :4000. The config refuses deploys.
- Any Firebase command run manually with `--config firebase.e2e.json` must also pass `--project demo-homegroups-e2e`; `.firebaserc` defaults to production.
- `firebase.json` has no `emulators` block. The standard config targets production by default; never start emulators against `recovery-connect-cad4b`.
- Package commands (tests, builds, function and hosting deploys) live in each package's `AGENTS.md`.

## Layout

- `mobile/`, `functions/`, `web/`, `scripts/`: see their `AGENTS.md`.
- `firestore.rules`, `firestore.indexes.json`, `storage.rules`: the deployed rules and indexes. Their tests live in `functions/src/tests/security-rules*.test.ts`.
- `shared-types.ts`, `shared-utils.ts`: used only by `scripts/`, never by `mobile/` or `functions/`.
- `docs/`: product, go-to-market and technical docs (index in `docs/README.md`).
- Don't edit: `_legacy/` (pre-monorepo copy), `docs/archive/`, `docs/_archive/`. `.github/workflows/` here is inert: GitHub runs only the repo-root `.github/workflows/`.

How the parts talk: mobile (Redux slices over a models layer) and web read Firestore directly and call callables; functions own every server-side mutation and all Stripe state.

## Conventions and invariants

- **Legacy identifiers stay.** Project `recovery-connect-cad4b`, iOS bundle and Android package `org.recoveryconnect`, the Xcode target `RecoveryConnect` and the deep-link scheme `recoveryconnect://` predate the Homegroups name. Renaming any of them needs a coordinated native, store and backend migration.
- **The web origin is hardcoded in several places.** `https://recovery-connect-cad4b.web.app` appears in `web/src/lib/deepLinks.js` (`WEB_ORIGIN`), other web components, mobile screens and components, `mobile/android/app/src/main/AndroidManifest.xml`, the iOS entitlements and `functions/src/callable/createIntergroup.ts` (`ALLOWED_REDIRECT_ORIGINS`). To move to a custom domain, grep the literal and change every hit in one PR (item HG-P1-2 in `docs/go-to-market/project-management.md`).
- **Stripe rules that span packages:**
  - Clients never hold a build-time publishable key. Mobile (`src/hooks/useStripePublishableKey.ts`) and web (`src/lib/stripeClient.js`) fetch it from the `getStripePublishableKey` callable.
  - Never hardcode a price ID. Functions resolve it from the product (`getDefaultPriceForProduct()`).
  - `groups/{id}` holds `stripeProductIdGroup` (`prod_…`) and `stripePriceIdGroup` (`price_…`). They are different fields; don't conflate them.
  - `SubscriptionStatus` uses Stripe's spelling `'canceled'`. Non-Stripe statuses (treasurer handoffs, meeting instances) use `'cancelled'`.
  - `intergroups/{id}`: `createdBy` is the immutable creator UID; `adminUids` is the permission list that admin-gated callables check.
  - Accounts, secrets, prices and the replay-safe group creation are in [functions/docs/stripe-billing.md](functions/docs/stripe-billing.md).

## Gotchas

- `firestore.rules.backup` is a fully open rule set (`allow read, write: if true`). Never deploy it or copy from it.
- A composite index created by hand in the console exists only in that project: a fresh environment lacks it and the query fails with `failed-precondition`. Commit every index to `firestore.indexes.json`.
- A rules change can break a client `list` query whose constraints no longer satisfy the rule. Run the rules tests and check the matching client queries.

## Before you finish

- Rules or index change: `cd functions && npm run test:rules`; storage rules: `npm run test:rules:storage`. CI runs both (`homegroups-firestore-rules`, `homegroups-storage-rules` in the root `ci.yml`).
- Package changes: the "Before you finish" list in that package's `AGENTS.md`.

## Safety

- `recovery-connect-cad4b` is production, and production Stripe is live. Treat every deploy as a production change and confirm it with the owner first. `homegroups-e2e` (`.firebaserc` alias `e2e`) is the E2E test backend.
- Anonymity is the product's core promise: group membership and meeting attendance reveal who is in recovery. Never log them, and don't widen who can read them in rules (this is why `getMeetingAttendance` reads a per-user index, not `meetingInstances.attendees`).

## More detail

- `docs/technical/architecture.md`: navigators, slices, models, collections. Read before structural changes.
- `docs/technical/security-rules.md` and `security-rules-quickref.md`: the rules model and claims fallback. Read before editing `firestore.rules`.
- `docs/technical/deep-linking.md`: deep links, universal links, QR check-in.
- `docs/technical/development.md`: first-time local setup.
- `docs/go-to-market/project-management.md`: launch blockers and work plan (supersedes `docs/operations/launch-blockers.md`).
- `docs/go-to-market/monetization.md`: pricing decisions (D-1).
- `docs/operations/stripe-webhook-setup.md`: webhook endpoints and Stripe CLI setup.
