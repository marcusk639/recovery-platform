# homegroups/CLAUDE.md

This is the **Homegroups** product directory within the `recovery-platform` monorepo (`recovery-platform/homegroups/`).

---

**Homegroups** is a React Native mobile app (iOS + Android) for 12-step recovery homegroups. Core concerns: anonymity, group autonomy, and simplicity.

Stack: React Native 0.88 (TypeScript, New Architecture, Hermes) · Firebase (Auth, Firestore, Functions, FCM, Storage, Hosting; RNFirebase 26.4.1, modular API) · Redux Toolkit · Stripe (`@stripe/stripe-react-native` pinned at 0.83.0, see `mobile/CLAUDE.md`)

## Firebase Projects

| Alias   | Project ID               |
| ------- | ------------------------ |
| default | `recovery-connect-cad4b` |

> The project ID `recovery-connect-cad4b`, the iOS bundle `org.recoveryconnect`, and the deep-link scheme `recoveryconnect://` are legacy identifiers retained for store/Firebase continuity. The canonical product name is now **Homegroups**; don't rename these without a coordinated native + backend migration.

---

## Subproject Memory

Per-area commands, architecture, and domain rules live in subdirectory CLAUDE.md files, lazy-loaded by Claude Code when working in those directories:

- [`mobile/CLAUDE.md`](mobile/CLAUDE.md) — React Native app commands, Redux/models architecture, navigation, mobile domain rules (DirectMessage, QR check-in).
- [`functions/CLAUDE.md`](functions/CLAUDE.md) — Cloud Functions commands, callable/trigger architecture, JWT claims, HTTP functions, backend Stripe details, facility callables.
- [`web/CLAUDE.md`](web/CLAUDE.md) — React web app commands, `WEB_ORIGIN` constant, facility dashboard web entry.

## Commands

### Firebase Emulators (root)

```bash
firebase emulators:start          # Starts Firestore :8080, Functions :5001, Auth :9099, Hosting :5000
# Emulator UI at http://localhost:4000
```

---

## Architecture

### Repository Layout

```
mobile/src/
  models/        # Firestore data-access layer (15 models: GroupModel, UserModel, etc.)
  store/slices/  # Redux Toolkit slices (26 total)
  screens/       # UI screens organized by domain
  navigation/    # React Navigation navigators
  types/         # TypeScript types (schema.ts = Firestore doc shapes)

functions/src/
  callable/      # Client-invoked Cloud Functions (94 total)
  triggers/
    auth/        # Auth event triggers (onUserCreated)
    firestore/   # Firestore document write triggers (17 active + 2 commented out: onGroupAdminUpdate, onGroupCreateFetchMeetings)
    pubsub/      # Pub/Sub scheduled functions (14 cron jobs)
    scheduled/   # Legacy scheduled functions (scheduledAnnouncementPublisher)
  http/          # HTTP-only functions (not callable), 4 deployed: stripeWebhook + stripeConnectWebhook (same file), getMeetingAttendance, googlePlacesProxy
  utils/         # Shared: firebase.ts, stripe.ts, stripeUtils.ts, location.ts
  index.ts       # All function exports (entry point)

web/src/
  pages/         # React web app pages (21 total)
  components/    # Shared UI components
  lib/           # deepLinks.js, WEB_ORIGIN constant

firestore.rules  # Firestore security rules (CRITICAL — test before deploying)
```

### Subproject architecture

Each subproject documents its own architecture in its CLAUDE.md (see [Subproject Memory](#subproject-memory) above). Cross-area summary:

- Mobile (Redux Toolkit + models layer → Firestore) calls Functions callables via `httpsCallable(getFunctions(), name)` (RNFirebase modular API; the namespaced `functions().httpsCallable()` form is gone from app code).
- Functions (callables + triggers + HTTP) own all server-side mutations and Stripe state.
- Web (React) is a thin admin/landing surface plus the facility dashboard.

---

## Critical Domain Rules

### Stripe / Subscriptions

- **Accounts:** production pays through **Regroup LLC** (`acct_1RJRFiRuYQlYKoSl`, live). Emulators and staging use the **Homegroups App sandbox** (`acct_1RNFH5ID2FGlm411`, Stripe CLI profile `homegroups`). Every Stripe value a function reads comes from Secret Manager in that project, bound in `functions/src/index.ts`. That includes the non-secret ones (`STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRODUCT_ID_GROUP`, `STRIPE_PRODUCT_ID_INTERGROUP_A/B`), because there is no committed functions `.env`.
- **Clients never hold a build-time publishable key.** Mobile (`src/hooks/useStripePublishableKey.ts`) and web (`src/lib/stripeClient.js`) ask the unauthenticated `getStripePublishableKey` callable, which refuses a publishable key whose live/test mode differs from the secret key's. The functions emulator refuses a live secret key (`utils/stripeKeyMode.ts`).
- Group admin subscriptions are **$24/year** (D-1 in `docs/go-to-market/monetization.md`; $12/year was the shipped price). Intergroup Tier A is $99/year and Tier B $249/year. Each price carries a lookup key (`homegroups_group_yearly`, `homegroups_intergroup_a_yearly`, `homegroups_intergroup_b_yearly`) in both accounts, so scripts resolve prices by lookup key instead of by ID.
- Stripe product ID is exported as `productIdGroup` from `functions/src/utils/stripe.ts` (env: `STRIPE_PRODUCT_ID_GROUP`). Price ID is fetched at runtime via `getDefaultPriceForProduct()` — never hardcode it.
- Firestore `groups` document stores `stripeProductIdGroup` (product ID, e.g. `prod_xxx`) and `stripePriceIdGroup` (price ID, e.g. `price_xxx`). These are distinct fields — do not conflate them.
- `stripeSubscriptionAttempt` (internal bookkeeping, `requestAdminAccessWithSubscription` only) — increments each time a compensated subscription-creation attempt is canceled, folded into the Stripe idempotency key so a retry after a real cancellation doesn't replay the canceled subscription's cached response. Never read/written by mobile or web clients.
- `groupCreationAttempts/{groupId}` (server-only; rules deny all clients) makes `createGroupWithSubscription` replay-safe. The mobile app sends an `attemptId`, persisted per user until its group exists; the group ID is derived from (uid, attemptId), and a lease on this reservation is taken before any Stripe call. A second call waits (`aborted`) while the lease is live (180 s), or resumes it once stale and reuses the Stripe customer/subscription recorded on it. The group is saved in a transaction fenced on the lease (`leaseId` must still be the caller's), so a call that outlived its lease cannot save; it cancels only Stripe objects not recorded for the call that took over. Every Stripe cancel/delete on an attempt renews the lease first (renew-then-mutate; a retried cancel renews before each try) and yields if it was taken over; if the lease check itself errors, the call makes no Stripe change at all, ends its lease and returns `unavailable`. Invariant: a call records its customer before creating any subscription, and a reservation that records a customer is kept until someone deletes that customer (which cancels any subscription on it), so a resume or the cleanup settles whatever a stopped call left. A resume deletes the previously recorded customer before recording its own, and stops retryably if that delete fails. A failing call ends its lease at once (`leaseAt` → epoch) but keeps `activeAt`. `scheduledGroupCreationCleanup` (hourly) settles reservations with no activity for over an hour and no group: it marks them `cleaning`, renews its own lease before each Stripe change, and a retry that resumes a `cleaning` reservation starts over without reusing the recorded IDs, but keeps their record and the `cleaning` status until it records a subscription of its own. Completed reservations carry `expireAt` (+30 days) for a TTL policy. Calls without `attemptId` (older app builds) skip all of this.
- `requestAdminAccessWithSubscription`'s group-document Stripe fields (`stripeCustomerId`, `stripeSubscriptionId`, `subscriptionStatus`, etc.) are written exactly once, atomically, inside the same Firestore transaction that grants `admins`/`isClaimed` — never speculatively beforehand. This is deliberate: a losing concurrent caller's Stripe identifiers must never be observable anywhere, so there's nothing for a race to corrupt.
- `SubscriptionStatus` type uses Stripe's spelling: `'canceled'` (one L). Non-Stripe statuses (e.g. business meeting handoffs) use `'cancelled'` (two L's).
- Intergroup subscriptions use `productIdIntergroupA` (env: `STRIPE_PRODUCT_ID_INTERGROUP_A`, tier A = up to 10 groups) and `productIdIntergroupB` (env: `STRIPE_PRODUCT_ID_INTERGROUP_B`, tier B = unlimited, stored as `maxGroups: 9999`). Checkout goes through the `createIntergroup` callable. Upgrades from tier A to tier B go through the `upgradeIntergroupTier` callable.
- Treatment center onboarding also uses `createIntergroup` with `type: "treatment_center"`. The callable accepts optional `successUrl` / `cancelUrl` to redirect to the correct web page after payment. `successUrl` / `cancelUrl` are validated against a server-side allow-list (`ALLOWED_REDIRECT_ORIGINS` in `functions/src/callable/createIntergroup.ts`) — see `docs/go-to-market/project-management.md` HG-P1-2 when switching domains.
- Intergroup documents (`intergroups/{intergroupId}`) use two distinct user-ID fields: `createdBy` (the original creator's UID, immutable) and `adminUids` (array of UIDs with admin access — used by `upgradeIntergroupTier` and other admin-gated callables for permission checks). The creator is added to `adminUids` on creation; additional admins can be added later.
- Each Stripe product must have a **default price** set in the Stripe Dashboard. If no default price is configured, `getDefaultPriceForProduct()` throws `'Product X has no default price set'` and all checkouts for that product fail at runtime. Verify after creating any new Stripe product (group, intergroup tier A, intergroup tier B).

> Area-specific domain rules (JWT claims trigger, HTTP function auth, DirectMessage type, QR check-in, Facility Dashboard internals) live in the relevant subproject CLAUDE.md. Anything that appears in this Critical Domain Rules section spans multiple areas.

---

## Testing Notes

See `mobile/CLAUDE.md` and `functions/CLAUDE.md` for test commands.

- Mobile CI: the `homegroups-mobile` job installs with `npm ci --ignore-scripts && npx patch-package`, then runs `tsc --noEmit` (0 errors), the ESLint ratchet (`mobile/scripts/eslint-ratchet.js`) and Jest. See `mobile/CLAUDE.md`.
- Android CI: the `homegroups-maestro-smoke` job (`.github/workflows/ci.yml`, JDK 17) validates the Gradle wrapper, builds the debug APK (RN 0.88, Gradle 9.4.1), then runs only `invite-code-join.yaml`, with `continue-on-error: true`. A green job proves the build, not the flow. Flows live in `mobile/maestro/flows/`.

---

## Root-Level Gotchas

- `shared-types.ts` / `shared-utils.ts` at the project root are **only** used by admin/migration scripts in `scripts/`. They are not imported by `mobile/` or `functions/`.
- `scripts/` contains one-off data migration and seeding scripts (not regular dev tooling). Run with `ts-node` from within `scripts/`.
- `web/src/lib/deepLinks.js` exports `WEB_ORIGIN` — it and the other origin files (9 in all) must change together when switching to a custom domain. See `docs/go-to-market/project-management.md` HG-P1-2 for the full list.

---

## Key Docs

| File                                      | Purpose                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `README.md`                               | Feature breakdown, data model, architecture overview                               |
| `docs/technical/`                         | Development, security-rules and billing docs                                       |
| `docs/go-to-market/project-management.md` | Launch blockers and work plan (supersedes `docs/operations/launch-blockers.md`)    |
| `firestore.rules`                         | Deployed security rules — changes require `firebase deploy --only firestore:rules` |
| `storage.rules`                           | Deployed security rules — changes require `firebase deploy --only storage:rules`   |

---

## Claude Code Automations

### Hooks (`.claude/settings.json`)

- **PreToolUse**: Blocks edits to `.env` files and lock files (package-lock, pnpm-lock, yarn.lock)
- **PostToolUse**: Auto-formats `.ts`, `.tsx`, `.js`, `.jsx`, `.json`, `.css`, `.scss`, `.md` with Prettier after every edit
- **PostToolUse**: Runs `tsc --noEmit` after edits to any file under `functions/src/` (errors stream to stderr, first 20 lines shown)

### MCP Servers (`.mcp.json`)

- **detox**: Detox E2E testing integration
- **firebase**: Firebase CLI tools (emulators, deploy, auth, Firestore)
- **context7**: Live documentation lookup for project dependencies

### Skills (`.claude/skills/`)

- `/iterative-review` — Iterative parallel code review loop tuned for RN + Firebase + Functions
- `/business-strategy` — Business strategy / planning skill
- Run/deploy/rules workflows are root skills: `homegroups-run-functions`, `homegroups-run-mobile`, `homegroups-run-web`, `homegroups-test-rules`

### Subagents (`.claude/agents/`)

Organized into `code-quality/` and `security/` subdirectories.

- `code-quality/cloud-function-reviewer` — Reviews Cloud Functions for idempotency, error handling, timeout/memory config, and cold-start optimization
- `code-quality/redux-slice-reviewer` — Reviews Redux Toolkit slices for selector memoization, entity adapter usage, thunk error handling, and state shape
- `security/firestore-rules-reviewer` — Reviews `firestore.rules` for permission gaps, missing auth checks, claims fallback correctness
- `security/stripe-reviewer` — Reviews Stripe code for price/product ID confusion and known regression patterns
