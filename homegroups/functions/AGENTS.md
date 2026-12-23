# Homegroups Cloud Functions

The Firebase Functions backend for Homegroups (Node 22, TypeScript): callables used by `../mobile` and `../web`, Firestore/auth/scheduled triggers, and a few HTTP endpoints. It deploys with `../firebase.json` to the project in `../.firebaserc`. Product-wide rules are in [`../AGENTS.md`](../AGENTS.md).

## Commands

Run from `homegroups/functions/`.

```bash
npm ci
npx tsc --noEmit             # typecheck (what CI runs); npm run build compiles to lib/
npm test                     # Jest; the security-rules suites skip themselves without emulators
npm run test:rules           # whole Jest suite inside the Firestore emulator, incl. security-rules.test.ts
npm run test:rules:storage   # same inside Storage + Firestore emulators: storage rules suites
npm run serve                # build, then the functions emulator only
npm run deploy:list          # list every exported function
npm run deploy:changed       # build, test, then LIST changed functions; deploys nothing
npm run deploy:batch:dry     # show what deploy:batch would deploy
npm run deploy:batch         # PRODUCTION: build, test, deploy functions changed since .deploy-cache, in batches
npm run deploy:from -- <N>   # PRODUCTION: resume a batch deploy from batch N
npm run deploy               # PRODUCTION: build, test, firebase deploy --only functions (all)
```

- Every deploy targets the default project, `recovery-connect-cad4b` (production, live Stripe). Confirm with the owner before running one. `../scripts/deploy-functions.sh --only fn1,fn2` deploys named functions.
- Batching exists because a full deploy hits Cloud Run quotas. The script records the deployed commit in `../.deploy-cache`.

## Layout

- `src/index.ts`: the only entry point. Every deployed function is re-exported here; a function not exported here is not deployed. Commented-out exports are disabled on purpose (reasons inline).
- `src/callable/`: one callable per file, invoked by clients with `httpsCallable(name)`.
- `src/triggers/firestore/`, `triggers/auth/`, `triggers/pubsub/` (scheduled jobs), `triggers/scheduled/` (one legacy scheduled job).
- `src/http/`: HTTP endpoints, not callables. `stripeWebhook.ts` (exports `stripeWebhook` and `stripeConnectWebhook`, Stripe signature auth), `getMeetingAttendance.ts` (`Authorization: Bearer <RATS_API_KEY>`, the only shared-secret endpoint), `googlePlacesProxy.ts`. Check `index.ts` for the current set.
- `src/utils/`: shared helpers (`callableWrapper.ts`, `claims.ts`, `subscriptionGuard.ts`, `rateLimit.ts`, `stripe.ts`, `runtimeSecrets.ts`, `v1Functions.ts`, ...).
- `src/api/`, `src/entities/`: meeting-directory clients and types (`recoveryApi.ts` calls recovery-api).
- `src/tests/` and `src/**/__tests__/`: Jest suites. `src/tests/security-rules*.test.ts` test `../firestore.rules` and `../storage.rules`.
- `src/migrations/`, `src/scripts/`: one-off backfills; not deployed.
- `docs/stripe-billing.md`: Stripe accounts, secrets, prices and the replay-safe paid flows.

## Conventions and invariants

- **Callables are v2** (`onCall` from `firebase-functions/v2/https`). Never use v1 `functions.https.onCall(config, handler)`: it silently ignores `region`.
- **Auth and input.** Every callable starts with `requireAuth(request)` and, when it writes client input, `validateData(schema, data)` (Zod), both from `src/utils/callableWrapper.ts`. Group-admin, role, ownership and claim checks stay in each callable; the wrapper doesn't cover them.
- **Unauthenticated on purpose:** `getPublicGroupProfile`, `submitPartnershipLead`, `getStripePublishableKey` (returns only the publishable key), `searchGroupsByName` and `searchGroupsByLocation`. The two searches serve onboarding before sign-in: they return only `pickPublicGroupFields` (`src/utils/publicGroupSearch.ts`), skip groups with `publicProfileEnabled == false`, and rate-limit signed-out callers (`rateLimitSignedOut`).
- **Secrets.** Read config from `process.env`; the names Secret Manager injects are listed in `src/utils/runtimeSecrets.ts`. Add a new secret there or it is undefined in production. `setGlobalOptions` binds them only to 2nd-gen functions, so build every 1st-gen trigger from `functionsV1WithSecrets` (`src/utils/v1Functions.ts`), never from a bare `firebase-functions/v1` builder.
- **Custom claims** are capped at 1000 bytes. `onMemberWrite` (`src/triggers/firestore/onMemberWrite.ts`) syncs them and truncates `memberGroups` past the cap; rules then fall back to document reads.
- **`groups/{id}.memberCount`** is owned by `onMemberWrite`: on every join or leave it recounts the group's `members` docs in a transaction (`syncGroupMemberCount.ts`). Clients can't update a group they don't administer, so nothing else keeps the count right.
- **Facility dashboard:** `getFacilityEngagementMetrics`, `getFacilityStats` and `exportFacilityComplianceReport` all gate on `intergroup.adminUids` containing the caller.
- **Quotes:** double quotes, enforced by `.eslintrc.js` (`quotes: ["error", "double"]`). There is no Prettier config here, so Prettier picks up the repo-root `.prettierrc` (`singleQuote: true`) and flips a file to single quotes. If a formatter did that, run `npx eslint --fix <file>`.

### Callable regions (invite-join outage, 2026-08-01)

A non-default `region` on a v2 callable is honored at deploy, but the client must call that same region or it gets `NOT_FOUND`. Mobile calls the default `us-central1` everywhere except where it explicitly uses `firestore().app.functions('<region>')`; web uses `getFunctions()` (also `us-central1`). `joinGroupByInviteCode` and `sendGroupInviteEmail` were pinned to `us-west1` / `us-east1` while the client called `us-central1`, so invite-join was 100% broken in production until both pins were removed. Regression tests: `src/__tests__/joinGroupByInviteCode.test.ts`. **Only set a non-default `region` if you also change every client call site to match.**

## E2E emulators

Run from `homegroups/functions/`:

```bash
npm run e2e:emulators      # port guard, build, secrets, start and seed; Ctrl-C stops
npm run e2e:seed           # reset and reseed a running suite
npm run emulator:secrets   # write .secret.local only
npm run stripe:listen      # forward sandbox webhooks to both Stripe webhook emulators
```

- The suite uses project `demo-homegroups-e2e` and `../firebase.e2e.json` (Auth :9099, Functions :5001, Firestore :8080, Storage :9199, UI :4000). The port guard fails if another product's emulator owns a port; Homegroups, Regroup and detox-recovery share these ports.
- `seed.js` only writes to loopback emulators for a `demo-` project. It resets Auth and Firestore, then creates the accounts from `../e2e/testAccounts.json`, their group and meeting, and the claims normally set by `onMemberWrite`.
- `.secret.local` is gitignored and contains emulator-only values. The writer accepts sandbox Stripe keys from `HOMEGROUPS_E2E_STRIPE_SECRET_KEY` / `HOMEGROUPS_E2E_STRIPE_PUBLISHABLE_KEY`, an existing test key, or `homegroups-e2e` Secret Manager; live keys and `STRIPE_TEST_*` values are refused. It resolves product IDs by sandbox price lookup keys. The Stripe CLI profile `homegroups` is used for webhook forwarding.
- `findMeetings` uses a local recovery-api emulator on :5002 when available; without it, the call fails closed and returns only Homegroups meetings. The emulator-only `emulator-admin-shim.js` restores `admin.firestore.FieldValue` and `Timestamp` through `NODE_OPTIONS`; production does not load it.

## Gotchas

- `npm test` without emulators silently skips `security-rules.test.ts`, `security-rules-storage.test.ts` and `security-rules-storage-media.test.ts` (see `jest.config.js`). A rules change is untested until you run `test:rules` / `test:rules:storage`.
- `npm run lint` is not a gate: the tree carries thousands of existing errors and CI doesn't run it. Lint the files you touch (`npx eslint <files>`).
- `firebase.json`'s functions `predeploy` runs `npm run build && npm test` again, so a red test blocks every deploy path.
- The functions emulator refuses a live Stripe secret key (`assertNotLiveInEmulator`).

## Before you finish

- `npx tsc --noEmit` and `npm test -- --forceExit` (CI job `homegroups-functions`). The pre-push hook runs `npm test` here.
- Rules or storage-rules change: `npm run test:rules` / `npm run test:rules:storage` (CI jobs `homegroups-firestore-rules` / `homegroups-storage-rules`, Node 22 + Java 21).
- `jest.config.js` `coverageThreshold` is a ratchet: raise it, never lower it.
- New callable: export it from `src/index.ts`, and check the mobile and web call sites use the same name and region.

## Safety

- Deploys go to production; Stripe there is live (accounts in `docs/stripe-billing.md`). Never set `STRIPE_TEST_*` in production: its presence flips every Stripe value to the test set.
- Never log names, emails or attendance; log error objects server-side and return sanitized `HttpsError` messages.

## More detail

- [docs/stripe-billing.md](docs/stripe-billing.md): read before touching subscriptions, intergroup checkout, webhooks or `src/utils/stripe*.ts`.
- `../docs/technical/security-rules.md`: the claims model the rules rely on; read before changing claims or `onMemberWrite`.
- `../docs/technical/push-notifications.md`, `../docs/technical/messaging-engineering.md`: FCM and messaging triggers.
- `../docs/operations/stripe-webhook-setup.md`: webhook endpoints and the Stripe CLI.
- `.claude/rules/typescript.md`, `.claude/rules/tdd.md` (repo root): TypeScript and test-first guidance.
