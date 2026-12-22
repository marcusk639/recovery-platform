# Cloud Functions

This directory contains the Firebase Cloud Functions backend for Homegroups. Loaded by Claude Code automatically when working inside `functions/`. See `../CLAUDE.md` for project-wide rules (including Stripe).

## Commands

```bash
npm run build                     # TypeScript compile
npm test                          # Jest unit tests
npm run test:rules                # whole Jest suite inside the Firestore emulator (emulators:exec); includes src/tests/security-rules.test.ts
npm run test:rules:storage        # same, Storage emulator (src/tests/security-rules-storage.test.ts)
npm run deploy                    # Deploy all functions
npm run deploy:changed            # Deploy only changed functions (preferred)
npm run deploy:batch              # Batch deploy with script
npm run deploy:from               # Deploy from a specific function onward
npm run deploy:batch:dry           # Dry run of batch deploy
npm run deploy:list               # List functions that would be deployed
```

## Architecture

Two function categories live under `src/`:

- **Callable** (`src/callable/`, 94 total): invoked directly by mobile and web clients via `firebase.functions().httpsCallable(name)`.
- **Triggers** (`src/triggers/`): event-driven — Firestore document writes (`firestore/`, 17 active + 2 commented out: onGroupAdminUpdate, onGroupCreateFetchMeetings), auth events (`auth/onUserCreated.ts`), Pub/Sub scheduled crons (`pubsub/`, 14 jobs), and one legacy `scheduled/scheduledAnnouncementPublisher.ts`.

HTTP-only functions live in `src/http/` and are NOT callables:

- `getMeetingAttendance.ts` — authenticated via `Authorization: Bearer <RATS_API_KEY>` (NOT Firebase Auth). The only function using this bearer-token pattern.
- `stripeWebhook.ts` — exports both `stripeWebhook` and `stripeConnectWebhook`; authenticated via Stripe signature verification.
- `googlePlacesProxy.ts` — Places API proxy.

Shared utilities live in `src/utils/` (notably `callableWrapper.ts`, `claims.ts`, `subscriptionGuard.ts`, `rateLimit.ts`, `stripe.ts`). All exports are wired through `src/index.ts`.

### Callable auth/validation

All callables use the shared `requireAuth`/`validateData` wrapper from `src/utils/callableWrapper.ts` (rolled out in Wave 6) for the base "is there a signed-in caller" check and, where client input is written to Firestore, Zod schema validation. Group-admin, role, ownership, and custom-claim checks remain individual per-callable business logic — the wrapper does not attempt to unify those. `getPublicGroupProfile.ts`, `submitPartnershipLead.ts`, `searchGroupsByName.ts` and `searchGroupsByLocation.ts` are intentionally unauthenticated and do not use `requireAuth`. The two group searches serve onboarding before sign-in: they return only `pickPublicGroupFields` (`src/utils/publicGroupSearch.ts`), skip groups with `publicProfileEnabled == false`, and rate-limit signed-out callers by address.

## Domain Rules

### Stripe

See `../CLAUDE.md` (Stripe / Subscriptions) for product IDs, `getDefaultPriceForProduct()` and `createIntergroup` / `upgradeIntergroupTier`.

### Custom JWT Claims

Claims have a **1000-byte limit**. The `onMemberWrite` trigger (`src/triggers/firestore/onMemberWrite.ts`) syncs claims and enforces this limit. When claims exceed the limit, Firestore security rules fall back to document reads.

The same trigger owns `groups/{id}.memberCount`: on every join or leave it recounts the group's `members` docs in a transaction (`syncGroupMemberCount.ts`). Clients can't update a group they don't administer, so nothing else writes the count when a member joins or leaves.

### Callable v1 vs v2 syntax

When a callable needs a non-default `region`, `memory`, `cpu`, or `timeoutSeconds`, use the **v2** form:

```ts
import { onCall, CallableRequest, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";

export const myCallable = onCall(
  { region: "us-west1", memory: "512MiB", timeoutSeconds: 60 },
  async (request: CallableRequest<MyData>) => { ... },
);
```

The v1 form `functions.https.onCall(config, handler)` accepts the config object at the call site but **silently ignores `region`** at deploy time — the function lands in `us-central1` regardless.

> **Region caveat (2026-08-01):** a non-default `region` on a v2 callable IS honored at deploy time, but the **client must call that same region** or it gets `NOT_FOUND`. The mobile client calls `functions().httpsCallable(name)` with the **default `us-central1`** everywhere except where it explicitly does `firestore().app.functions('<region>')`. `joinGroupByInviteCode.ts` and `sendGroupInviteEmail.ts` were pinned to `us-west1`/`us-east1` while the client called `us-central1`, so invite-join was 100% broken in prod. Both region pins were removed (2026-08-01) so they deploy to `us-central1` like the other ~90 callables. **Only add a non-default `region` if you also update every client call site to match.**

### Facility / Treatment-Center Dashboard

`getFacilityEngagementMetrics`, `getFacilityStats` and `exportFacilityComplianceReport` all gate on `intergroup.adminUids.includes(request.auth.uid)`.

## Testing

- Unit tests: `npm test` (Jest).
- Rules tests: `test:rules` / `test:rules:storage` (see Commands). CI: Node 22, Java 21 for the rules jobs.

## E2E emulators (`scripts/e2e/`)

```bash
npm run e2e:emulators      # whole suite, seeded, foreground
npm run e2e:seed           # reset + reseed a running suite (idempotent)
npm run emulator:secrets   # rewrite .secret.local only
npm run stripe:listen      # forward sandbox webhooks to the stripeWebhook / stripeConnectWebhook emulators
npm run stripe:trigger:payment-succeeded   # also stripe:trigger:invoice-paid
```

- Project `demo-homegroups-e2e`, config `../firebase.e2e.json`. `ports.js` aborts (exit 3) when any emulator port is taken, as lsof reports it or a connect to 127.0.0.1 succeeds (so it fails closed without lsof); Regroup and detox-recovery use the same ports. `jdk.sh` picks JDK 21+ (Homebrew `openjdk@21` fallback).
- `seed.js` writes only to loopback emulators of a `demo-` project (`guard.js`). It clears Auth and Firestore, then writes the accounts in `../e2e/testAccounts.json` (admin and member of `e2e-group-1`, plus a user with no group), the group, member docs, one meeting, and the claims `onMemberWrite` would set.
- `.secret.local` (gitignored, 0600) holds every declared secret. `write-emulator-secrets.js` resolves the product IDs from the sandbox lookup keys (`homegroups_group_yearly`, `_intergroup_a_yearly`, `_intergroup_b_yearly`) and the webhook secret from `stripe listen --print-secret`, through the Stripe CLI profile `homegroups`. That profile is OAuth-only, so the API keys come from, in order: `HOMEGROUPS_E2E_STRIPE_SECRET_KEY` / `HOMEGROUPS_E2E_STRIPE_PUBLISHABLE_KEY`; a test key already in `.secret.local`; `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` in `homegroups-e2e` Secret Manager (read through `gcloud`; skip with `HG_E2E_SKIP_STAGING=1`). Without any of them it writes a placeholder, and every Stripe call fails. Live keys are refused. Any `STRIPE_TEST_*` line, or variable in the launching shell, would switch `utils/stripe.ts` to the `STRIPE_TEST_*` names, so the writer refuses such lines and the start script unsets such variables.
- `findMeetings` points at a local recovery-api emulator (`:5002`, `demo-recovery-api`). When none is running, the call is refused at once and it returns only Homegroups' own meetings.
- The emulator binds `admin.firestore`, which drops `admin.firestore.FieldValue` / `.Timestamp` (used about 240 times). `emulator-admin-shim.js` restores them: `.secret.local` preloads it into the function workers through `NODE_OPTIONS`. Production is not affected. Importing from `firebase-admin/firestore` would remove the need for it.
