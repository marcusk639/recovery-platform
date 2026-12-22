# Regroup

Sober-living house management for operators, house staff and residents (Regroup's "guest" = resident). Production
Firebase project `phoenix-cleanhouse`; staging `regroup-e2e`. The mobile app's internal codename is `rats`
(`mobile/app.json` `name`/`displayName`, the iOS target and bundle id): keep it for store and Firebase continuity.

**No live users (owner, 2026-11-10):** no house is in live use, so a bug that left production data wrong needs no
backfill. Deploys and live writes still need the owner's approval.

| Directory                           | What it is                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------- |
| [`mobile/`](mobile/AGENTS.md)       | React Native app (iOS and Android); also holds the Firestore/Storage rules in `firebase/` |
| [`functions/`](functions/AGENTS.md) | Cloud Functions, `default` codebase: callables, triggers, Stripe webhooks, scripts        |
| [`web/`](web/AGENTS.md)             | Angular 9 marketing site, signup and billing, with SSR (its functions are codebase `web`) |
| [`portal/`](portal/AGENTS.md)       | Operator web portal that bundles `mobile/src` in place; emulator-only so far              |
| [`e2e/`](e2e/AGENTS.md)             | Payment suite, launch check, Stripe sandbox and staging scripts (Jest)                    |
| `scripts/`                          | Deploy hooks and helpers shared by the packages (below)                                   |
| `docs/`                             | Product, technical and operations docs (index: `docs/README.md`)                          |

`_legacy/` and `Auto Run Docs/` are archives: don't edit them.

## Firebase config

- Project pin: `.firebaserc` (`default` and `dev` are both `phoenix-cleanhouse`); `web/.firebaserc` also defaults to
  it, and `mobile/firebase/` has none. A deploy without `--project` goes to production.
- `firebase.json` deploys the functions: its `functions.predeploy` runs `scripts/preflight-billing.js` and
  `scripts/preflight-demo-account.js`. Rules, indexes and their `firebase.json` are in `mobile/firebase/`, whose
  Firestore and Storage predeploy also runs `preflight-demo-account.js`.
- Emulator-only configs, which name no project: every resource in them has a `predeploy`
  (`scripts/refuse-emulator-deploy.js`) that refuses `firebase deploy --config` with them, which would otherwise ship to
  production. The emulators never run predeploy hooks.
  - `firebase.e2e.json` (functions 5001, auth 9099, firestore 8080, storage 9199, UI 4000): the repo-root
    `scripts/test-prep.sh` starts it as `demo-regroup-e2e` for the Maestro flows.
  - `firebase.payments.json` (offset ports so it runs beside the above: auth 9399, functions 5101, firestore 8180,
    storage 9599, hub 4410, no UI): `e2e/scripts/run-payment-suite.sh`, as `demo-regroup-payments`.
  - `firebase.portal.json` (auth 19099, functions 15001, firestore 18080, storage 19199): `portal/scripts/e2e.sh`.
  - `mobile/firebase/firebase.json` runs rules-only emulators (auth 9099, firestore 8080, storage 9199, UI 4000; no
    functions) for the rules and integration suites.
- `scripts/`: `deploy-batched.sh` (quota fallback; `ALL_FUNCTIONS` must list every export, tested),
  `stripe-prices.env` (committed non-secret price ids and config; `functions`' `env:write` copies it into the deploy
  env), `generate-function-inventory.js` (regenerates `FUNCTION_AUDIT.md` by hand), Stripe helpers for `functions`.
- `app-links.json` is the single source for universal links, used by the web build (`web/AGENTS.md`).

## Conventions and invariants

- **Stripe amounts are integer US cents** (`50000` = $500.00), converted only at the UI boundary.
- **Subscriptions** are 6-tier flat pricing (`SUBSCRIPTION_TIERS` in `functions/src/config.ts`), monthly or annual,
  gated by `TIER_BILLING_ENABLED`. The legacy per-house/per-guest model is gone; its code in
  `functions/src/api/stripe.ts` is unreachable. Details: `functions/docs/billing-and-rent.md`.
- **Account deletion** is a resumable orchestrator in `functions/src/accountDeletion/`. It also removes the user's chore
  photos in every house (`houses/*/chore-evidence/{uid}/`) and their `claims-updates` doc. Stripe ownership is proven
  only by `metadata.userId`.
- **Activity disputes** (owner rules): an activity is never disputed, decided or reopened by the person who did it
  (`residentUid`, the guest doc's account, or `loggedBy`); only house admins decide or undo a decision; once an
  activity has any dispute history nobody deletes it and its identity fields are frozen; `onActivityWritten` owns the
  live list, archive and decision log, and clients write only the activity. Read
  `docs/technical/activity-disputes.md` before touching activity rules, the trigger or the Disputes screen.
- A rule that makes a field server-owned ships after the function that maintains it (e.g. M7's `currentCapacity`:
  `functions/docs/deploy.md`, "Ordering").

## Gotchas

- **A fresh worktree** lacks the gitignored `functions/.secret.local` (emulator secrets): copy it in from your main
  checkout, never the other way round. The payment suite and the portal browser tests need it.
- The commit hook's test gate (`.claude/agent-gates/verify-diff.sh`) counts test cases per file, so a test moved to
  another file blocks the commit as a drop in its old one: keep a moved test in its original file.

## Payment suite

`cd e2e && npm run test:payments -- <filter>`: the payment server tests against `firebase.payments.json` and the local
Stripe sandbox (setup in `mobile/maestro/README.md`). It also runs nightly in CI against a separate CI sandbox
(`.github/workflows/regroup-payment-suite.yml` at the repo root).

- Red rows are deliberate: each `fail` row in `mobile/docs/e2e/coverage-matrix.md` waits on a named fix, and a row is
  `pass` only when its test covers the row's whole Action.
- A Stripe test-clock stall can time a lifecycle test out at 180 s; rerun it alone with `-t` before calling it red.

## Safety

- Default project is production everywhere. Staging commands always name `--project regroup-e2e` (or
  `REGROUP_SCRIPT_TARGET=regroup-e2e` for functions scripts).
- `functions/service-key.json` (gitignored) is the production service key; scripts read it by default.
- Never log PII: names, contact details, health or recovery status, test results, per-resident amounts.

## More detail

- `functions/docs/deploy.md`: deploy commands and ordering for any production change.
- `docs/technical/architecture.md`: end-to-end architecture, collections and the role system.
- `docs/operations/environment-and-secrets.md` (every env var and secret); `docs/operations/launch-manual-tasks.md`
  (launch checklist and owner steps); `docs/go-to-market/roadmap.md` and `monetization.md` (roadmap, pricing).
- `FUNCTION_AUDIT.md`: generated function inventory (regenerate by hand, see its header).
- Repo-root `.claude/rules/regroup-*.md` (callable contracts, Firestore gotchas, house roles and invitations, paywall,
  refunds and disputes): plain markdown, readable by any agent.
