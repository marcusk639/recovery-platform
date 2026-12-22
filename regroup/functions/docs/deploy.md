# Deploying regroup/functions

Moved from `regroup/functions/CLAUDE.md` ("Deploy", "One-time IAM", indexes) and `regroup/CLAUDE.md` (the M7 order)
when they became AGENTS.md files. Every production deploy needs the owner's approval. The checklist to run first is
in `../../docs/operations/environment-and-secrets.md` ("Before a production functions deploy").

## The deploy command

From `regroup/`, building first:

```bash
npm --prefix functions ci
npm --prefix functions run env:write -- --project phoenix-cleanhouse
npm --prefix functions run stripe:verify-live -- --project phoenix-cleanhouse
npm --prefix functions run build
firebase deploy --only functions
```

- The deploy config lives only in the gitignored `functions/.env.<project>`, so a clean worktree has none until
  `env:write` writes it (from `../../scripts/stripe-prices.env`), and the preflight refuses the deploy without it.
- `package.json` `main` is `lib/index.js`. The `functions.predeploy` hooks in `regroup/firebase.json` run
  `scripts/preflight-billing.js` and `scripts/preflight-demo-account.js` (see `demo-account.md`), never the
  TypeScript build. `npm run deploy` inside `functions/` is only `firebase deploy --only functions`, with no build, so
  it ships `lib/` as it is (stale or missing): don't use it.
- `regroup/firebase.json`'s `functions.ignore` keeps `*.local`, `service-key.json`, `.claude/` session files and
  `coverage/` out of the upload (`src/__tests__/deployConfig.test.ts` pins the list).
- `npm run deploy:batched -- --project <id>` (`../../scripts/deploy-batched.sh`) is the fallback for deploy quotas
  only. It builds first, refuses without `--project`, and deploys only the names in `ALL_FUNCTIONS`
  (`src/__tests__/deployList.test.ts` checks that list against the exports).
- A non-interactive deploy needed `--force` for retried triggers at launch (2026-12-04), and Cloud Build/Run 429
  quotas made some functions retry: after such a run, check each function's state, not just the CLI's exit. Before
  passing `--force`, run `firebase functions:list` and decide about every deployed function the code no longer
  exports, because `--force` deletes them without asking.

## One-time IAM, per project, before documents can open

`getDocumentLink` (`src/callable/documentLinks.ts`) signs a v4 URL with no private key, through the IAM Credentials
`signBlob` API, so the functions' runtime account (`<project number>-compute@developer.gserviceaccount.com`) needs
`roles/iam.serviceAccountTokenCreator` on itself. Editor doesn't include it. Without it every call fails as
`internal` and the app shows "Couldn't open the document". Grant it, and keep `iamcredentials.googleapis.com`
enabled:

```bash
gcloud iam service-accounts add-iam-policy-binding <number>-compute@developer.gserviceaccount.com \
  --member=serviceAccount:<number>-compute@developer.gserviceaccount.com \
  --role=roles/iam.serviceAccountTokenCreator --project <project>
gcloud iam service-accounts get-iam-policy <number>-compute@developer.gserviceaccount.com --project <project>  # check
```

On 2026-11-14 `regroup-e2e` had the API enabled but no grant.

## Indexes are not part of a rules deploy

`regroup/mobile/firebase/firestore.indexes.json` is the source of truth (wired via `mobile/firebase/firebase.json`);
mobile's `deploy:rules` is only `--only firestore:rules,storage`. Deploy indexes with
`cd mobile && npm run deploy:indexes` from `regroup/`. A `balance`→`rentOwed` rename in `6e67faf` (2026-06-01) left the committed
index stale, and `scheduledRentCollection` threw `FAILED_PRECONDITION` on every single run for months while Cloud
Scheduler went unwatched. After changing any composite query, run `deploy:indexes` and confirm the index reports
READY.

## Ordering: functions before the rules that depend on them

A rule that makes a field server-owned must not go live before the function that maintains it.

- **Occupancy (M7, 2026-12-15): `houses/{id}.currentCapacity` is server-owned.** It is the house's residents with
  status `active`, recounted by `onGuestWrite` and the daily `houseOccupancySweep`, and the rules refuse any client
  change. Order: (1) functions, so the onGuestWrite recount is live; (2) from `functions/`,
  `npm run backfill:house-occupancy:dry-run`, then `:apply`, then `backfill:house-listings` the same way; (3) the
  rules (`cd mobile && npm run deploy:rules` from `regroup/`); (4) the app. App builds from before M7 write the count in the same
  batch as a guest create or delete, so once the rules deploy they can't add or delete residents (owner: no live
  users, test builds only).
- **Demo account claim:** `npm run demo:mark-account` before the functions and rules that read the claim
  (`demo-account.md`).
- **#141 + #145 (dispute identity, house roles):** `../../docs/technical/activity-disputes.md` ("Deploy order").
