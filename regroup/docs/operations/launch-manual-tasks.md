# Regroup launch: the manual tasks

> **Date:** 2026-12-04 (status updated 2026-12-05)
> **Author:** Claude Code, from the launch plan and the runbooks it links (review before following)
> **Estimated time:** 1 to 2 weeks end to end, mostly legal review and App Review. Hands-on: the deploy is one
> sitting of a few hours, the Stripe Dashboard under an hour, alerts about a day, the live smoke test half a day.
> **Risk level:** High. This is the first deploy that can take real money, and several steps write to production
> and can't be undone.

**Status as of 2026-12-05: see each item.** The B1 deploy ran on 2026-12-04 from `origin/main` `07778ca9`, with S7,
the webhook events of M2 and the M4 alerts. What it finished reads "done 2026-12-04" with its evidence. On 2026-12-05
the TTL policies were confirmed `ACTIVE` and the two typo indexes were deleted. The Stripe Dashboard settings, Sentry,
C7b/C7c and most of Phases 5 to 8 are still open.

## What's left (2026-12-05)

Every open task, in the order to do it. Each links to its entry below, which has the steps, **Done when** and
**Needs**. None of it needs new code.

**Check progress with `npm run launch:check`** (from `regroup/e2e`). It reads production without writing to it and
prints PASS, FAIL, SKIP or INFO per task id: the deployed rules, indexes, TTL, backups, scheduler jobs, functions,
runtime env, secret versions, IAM, alerts, phone sign-in, the web routes, app links, the privacy policy and DMARC with
`gcloud` signed in; the Customer Portal, legacy subscriptions and live prices with `STRIPE_LAUNCHCHECK_KEY` (a
restricted `rk_live_` key with read access); webhook drift with `STRIPE_WEBHOOK_READ_KEY_PRODUCTION` (the drift job's
key); the Sentry scrubbers with `SENTRY_READ_TOKEN`. A group whose
credential is missing is skipped. On 2026-12-06 the `gcloud` and web groups gave 16 PASS, 2 INFO and 3 FAIL: B5, B3
and the DMARC record, all below.

**Next: owner only, no dependency on anything else (about a day of hands-on work):**

1. **Stripe Dashboard, live, four settings** ([Phase 3](#phase-3-right-after-the-deploy)):
   - a Customer Portal configuration with Switch plans off (M2 b);
   - dunning ends within one billing period (M2 c);
   - the Stripe-hosted confirmation link and its reminders (M2 e, runbook 6b);
   - Smart Disputes auto-respond off, on both the Payments and the Connect disputes pages (M2 f, runbook 5c).
2. **Sentry** ([C10](#phase-4-monitoring-and-alerts)): the mobile project's (`4306202`) three scrubber settings first,
   before any store build; then the `regroup-web` and `regroup-server` projects and the DSN commit.
3. **Legacy subscriptions** ([Phase 3](#phase-3-right-after-the-deploy) C7b and C7c, then
   [Phase 5](#phase-5-verification) B2 b): decide the refund-receipt email (Phase 1); create a restricted `rk_live_`
   key; cancel the 7 subscriptions; approve the refund count and total, then refund; then the webhook secret check (C8).
   The cancellations and refunds can't be undone.
4. **Android app links** ([Phase 7](#phase-7-store-builds-and-submission-b5-rg-p0-3) B5): the Play app-signing SHA-256
   into `regroup/app-links.json` (a one-line commit), then rebuild and redeploy the web.

**Also open (not recorded as done here; if one is already done, tick it with its evidence):**

- Phase 1: rotate the key in `e0d94a63` (M6); decide on the contact data in git history; the secrets and the SendGrid
  sender.
- Phase 3: the runtime-environment half of the config check.
- Phase 5: the publishable keys (B2 a, before the store build); a DMARC record for `regroup-app.com`, then an
  invitation reaching an outside inbox (B2 c); the
  RG-P0-2 test-mode rows, 3-D Secure first; DEVS-027 and DEVS-028; the push taps.
- Phase 6: the privacy policy (B3). Start now: it blocks the store submission.
- Phase 7: Apple accounts (RG-P0-3), the device pass, the builds, the store answers, review.
- Phase 8, in order, once everything above is done: the live smoke test (B6), open sales (B7), the minimum app version.
- Phase 9: check the first run of the rewritten `weeklyTransfers` (Sunday 2026-12-06 08:00 UTC); the dispute-evidence
  lifecycle rule; S14.

## Context

This is the one ordered checklist of what a person must do, by hand, before Regroup can launch and take real money.
No step needs new code. Two steps commit a config value (the Play fingerprint and the Sentry DSNs); they are marked.

It covers the OPS items of the launch plan,
[plan-regroup-2026-11-27.md](../../../docs/launch-readiness/plan-regroup-2026-11-27.md) (B\*, M\*, S\*, the
[Update 2026-12-03](../../../docs/launch-readiness/plan-regroup-2026-11-27.md#update-2026-12-03) owner ops and the
[§5 questions](../../../docs/launch-readiness/plan-regroup-2026-11-27.md#5-open-questions)). The plan is the master
list: if this checklist and the plan disagree, the plan wins, and this file is wrong.

**Who:** the owner, or someone with owner access to the Stripe account `acct_1GfryQKsstp3aqoP`, the Google Cloud and
Firebase project `phoenix-cleanhouse`, Sentry, App Store Connect and Play Console.

**Detailed steps live elsewhere.** Each task links to them; this file doesn't repeat them:

- **Go-live runbook:** [manual-tasks/2026-11-22-launch-go-live.md](manual-tasks/2026-11-22-launch-go-live.md), Parts A
  to F (steps A1 to A7, C0 to C10).
- **Billing runbook:**
  [billing-go-live-runbook.md](../launch-readiness/billing-go-live-runbook.md) (RG-P0-1 steps 1 to 7 with 5a to 5d
  and 6b, the RG-P0-2 checks, RG-P0-3).
- **Support after launch:** [rent-refunds-and-disputes-runbook.md](rent-refunds-and-disputes-runbook.md).

Each task shows: the plan ID, what to do, where, the detailed steps, **Done when**, **Needs** (what must be done
first) and **Status**.

## Prerequisites

- [ ] The owner has lifted the deploy freeze (§5 open question: "When does the owner lift the deploy freeze?"). Only
      Phase 1, 6 and 7's long-lead items may start before it.
- [ ] Tools: `firebase-tools` from npm (not Homebrew), `gcloud` signed in as an owner of `phoenix-cleanhouse`, and the
      Stripe CLI on Regroup live (`stripe switch acct_1GfryQKsstp3aqoP --live`). See the go-live runbook's
      [Prerequisites](manual-tasks/2026-11-22-launch-go-live.md#prerequisites).
- [ ] A clean worktree at the current `origin/main`. Everything the plan needs from engineering is merged (plan,
      Update 2026-12-03: "Still to build: nothing for launch").

## Phase 1. Before the deploy

Start these now. None of them needs the freeze lifted.

- [ ] **M6. Rotate the service-account key in local commit `e0d94a63`.** Status: open.
  - Where: Google Cloud console → IAM & Admin → Service accounts (project `recovery-platform-e6cb3`) → the key → delete;
    then `git branch -D feat/regroup-tier-billing`.
  - Steps: go-live
    [A2](manual-tasks/2026-11-22-launch-go-live.md#a2-rotate-the-key-in-the-local-commit-e0d94a63-m2).
  - Done when: the key id from that commit is gone from the account's key list and the branch is deleted.
- [ ] **Old M1. Decide on the contact data in git history.** Status: open (§5 open question).
  - Where: owner decision. The CSVs are off `main` (#291); history still has them.
  - Steps: go-live
    [A1](manual-tasks/2026-11-22-launch-go-live.md#a1-remove-the-contact-data-from-the-public-repository-m1)
    ("Then decide").
  - Done when: the owner has decided on a history rewrite and on notifying the people listed.
- [x] **Phone sign-in off (old M11, #288).** Status: done: `launch:check` read the Phone provider as disabled on
      2026-12-06. Carried from the go-live runbook; the 2026-11-27 plan doesn't track it.
  - Where: Firebase console → `phoenix-cleanhouse` → Authentication → Sign-in method → Phone.
  - Steps: go-live [A5](manual-tasks/2026-11-22-launch-go-live.md#a5-turn-off-phone-sign-in-m11-288).
  - Done when: the Phone provider shows **Disabled**.
- [ ] **Secrets exist, and SendGrid can send.** Status: open.
  - Where: `gcloud secrets list --project phoenix-cleanhouse`; the SendGrid account's sender settings.
  - Steps: go-live
    [C0](manual-tasks/2026-11-22-launch-go-live.md#c0-secrets-exist-in-secret-manager-and-sendgrid-can-send); billing
    runbook RG-P0-1 step 3.
  - Done when: all nine bound secrets are listed, and `admin@regroup-app.com` shows as a verified sender.
- [ ] **Decide: does Stripe email a refund receipt for the legacy refunds?** Status: open (§5, #348).
  - Where: Stripe Dashboard → Settings → Customer emails → Refunds.
  - Steps: go-live
    [C7c](manual-tasks/2026-11-22-launch-go-live.md#c7c-refund-the-legacy-subscription-that-billed-m7) (decide before
    you start).
  - Done when: the setting matches the owner's decision. Needed before Phase 3's C7c.
- [ ] **Optional: rehearse the deploy on staging.** Status: open.
  - Where: `--project regroup-e2e`.
  - Steps: go-live [Notes & Gotchas](manual-tasks/2026-11-22-launch-go-live.md#notes--gotchas) (last item).
  - Done when: steps C3 to C6 have run on staging. Also the place for Phase 5's evidence-upload smoke test.

## Phase 2. The deploy (B1)

One sitting, in this order. Run from `regroup/` in the clean worktree. If a step fails, stop and use the plan's B1
rollback (Cloud Run revision for a function, rules history, Hosting release history).

> **Warning:** steps 0, 6 and 7 write to production and can't be undone. Only S7's backup or PITR (7 days) recovers
> data. Do step −1 first.

- [x] **B1 −2. Sign in for the scripts.** Status: done 2026-12-04: the demo mark, the predeploy hooks and the backfill
      ran with it.
  - Where: `gcloud auth application-default login`, as an owner of `phoenix-cleanhouse`.
  - Steps: go-live
    [A7](manual-tasks/2026-11-22-launch-go-live.md#a7-sign-in-for-the-scripts-and-record-the-rollback-points) step 1.
  - Done when: the login succeeds. The demo mark, `switch:set`, the backfill and the predeploy hooks read Firestore with
    it.
- [x] **B1 −1 (S7). Delete protection and a daily backup schedule.** Status: done 2026-12-04: delete protection
      ENABLED; daily backup schedule with 14-day retention
      (`backupSchedules/11ddc1c2-aec3-471e-bf8f-d98330f584b6`; go-live A6 says 7 days); PITR was already on.
  - Where: `gcloud firestore databases update --delete-protection …` and `gcloud firestore backups schedules create …`.
  - Steps: go-live [A6](manual-tasks/2026-11-22-launch-go-live.md#a6-backups-and-delete-protection-s7);
    [data-recovery.md](data-recovery.md#current-settings).
  - Done when: `databases describe` shows `DELETE_PROTECTION_ENABLED`, and `backups schedules list` shows the daily
    schedule.
- [x] **B1. Record the rollback points.** Status: done 2026-12-04: functions list recorded; the Firestore ruleset
      was `b7698cc3`'s and Storage `78cbbf85`'s, both matching the committed files (no console drift).
  - Where: `gcloud functions list … > deployed-before.txt` (outside the repository); the Firestore, Storage and
    Hosting release names from the console.
  - Steps: go-live
    [A7](manual-tasks/2026-11-22-launch-go-live.md#a7-sign-in-for-the-scripts-and-record-the-rollback-points) step 2.
  - Done when: the file lists every deployed function and the three release names are written down.
- [x] **B1 step 0. Mark the App Review demo account.** Status: done 2026-12-04: applied to uid
      `v9xIDoqSXxR2eH5VQTzmsfN6H2p1` (found by the demo email); re-run after step 1, claim already present.
  - Where: `cd functions && npm run demo:mark-account` (dry run), then `-- --uid <uid> --apply`.
  - Steps: go-live
    [C2b](manual-tasks/2026-11-22-launch-go-live.md#c2b-mark-the-app-review-demo-account-s5-before-c3-and-c4).
  - Done when: the output is `{"outcome":"marked",…}` for the uid you checked against the App Review account. The
    functions and rules deploys refuse to run until this is done. Re-run it after step 1.
- [x] **B1 step 0b. Deploy the Firestore indexes first, and wait.** Status: done 2026-12-04: all 32 indexes READY.
      Two live-only typo indexes, `na-meetings (day, gehoash)`, were left in place and deleted on 2026-12-05 (see
      Phase 9).
  - Where: `cd mobile && npm run deploy:indexes`.
  - Steps: plan B1 step 0b; billing runbook RG-P0-1 step 5.
  - Done when: every index reports READY, including `paymentDisputes (evidenceState, dueBy)` and the two `chat` and two
    `drug-tests` indexes. Without the dispute index the hourly evidence job fails every run.
- [x] **B1 step 1. Functions.** Status: done 2026-12-04: `stripe:verify-live` OK (account `acct_1GfryQKsstp3aqoP`,
      12 prices); all 77 functions deployed and ACTIVE, with `--only functions:<ALL_FUNCTIONS>` and `--force`; 23 hit
      Cloud Build/Run 429 quotas and succeeded on the CLI's retry. `gcloud functions describe
    createOperatorSubscription` binds `STRIPE_SECRET_KEY` version 7 (the latest enabled) and `SENDGRID_API_KEY` 1.
  - Non-interactive deploys need `--force` (for the retried triggers). After a run with 429s, check each function's
    state, not just the CLI's exit.
  - Where: `npm --prefix functions ci && npm --prefix functions run env:write -- --project phoenix-cleanhouse && npm
--prefix functions run stripe:verify-live -- --project phoenix-cleanhouse && npm --prefix functions run build &&
firebase deploy --only functions` (the command in `regroup/functions/docs/deploy.md`).
  - Steps: go-live [C1](manual-tasks/2026-11-22-launch-go-live.md#c1-generate-and-check-the-production-config),
    [C2](manual-tasks/2026-11-22-launch-go-live.md#c2-prove-the-config-against-live-stripe-before-deploying),
    [C3](manual-tasks/2026-11-22-launch-go-live.md#c3-functions).
  - Done when: `stripe:verify-live` prints `account acct_1GfryQKsstp3aqoP OK`; every function deploys; `gcloud functions
describe createOperatorSubscription` shows `STRIPE_SECRET_KEY` at version 7, and `connectStripeAccount` has
    `CONNECT_BASE_URL=https://regroup-app.com/connect`.
  - Needs: steps 0 and 0b.
- [x] **B1 step 2. Rules, and the Storage cross-service grant (runbook 5d).** Status: done 2026-12-04: Firestore
      and Storage rules released; the deploy did not prompt, so `roles/firebaserules.firestoreServiceAgent` was
      granted to `service-155667333239@gcp-sa-firebasestorage.iam.gserviceaccount.com` with `gcloud` (verified).
  - Where: `cd mobile && npm run deploy:rules:dry && npm run deploy:rules`. When it asks to grant the Storage service
    agent the "Firebase Rules Firestore Service Agent" role, answer **yes**. A non-interactive deploy skips that
    prompt: grant the role with `gcloud projects add-iam-policy-binding` instead.
  - Steps: go-live [C4](manual-tasks/2026-11-22-launch-go-live.md#c4-rules); billing runbook RG-P0-1 step 5d.
  - Done when: both rulesets release, and Google Cloud console → IAM ("Include Google-provided role grants") lists that
    role on the account ending `@gcp-sa-firebasestorage.iam.gserviceaccount.com`. Without it every dispute-evidence
    upload is refused.
- [x] **B1 step 4. Web hosting and the `ssr` function.** Status: done 2026-12-04: `hosting,functions:web:ssr`
      deployed; `/`, `/pricing`, `/signup`, `/login`, `/invite` and `/checkout-return` answer 200, server-rendered; the
      AASA is served; `assetlinks.json` is `[]` until the Play SHA-256 is in (Phase 7).
  - Where: `cd web && npm run build`, then the global CLI: `firebase deploy --only hosting,functions:web:ssr`
    (`regroup/web/AGENTS.md`; the local firebase-tools 8.2.0 behind `npm run deploy` is unverified for this package).
  - Steps: go-live [C6](manual-tasks/2026-11-22-launch-go-live.md#c6-web-hosting-the-connect-rewrites); billing runbook
    RG-P0-1 step 5b.
  - Done when: `https://regroup-app.com/connect/stripe-refresh` reaches the function, not the Angular page, and
    `/invite` and `/checkout-return` no longer show the 404 page.
- [x] **B1 step 5. Backfill the house search listings.** Status: done 2026-12-04: applied to 180 houses, 20 written,
      160 unchanged.
  - Where: `cd functions && npm run backfill:house-listings:dry-run`, then `:apply`.
  - Steps: go-live
    [C5a](manual-tasks/2026-11-22-launch-go-live.md#c5a-backfill-the-house-search-listings-after-c3-c4-and-c5).
  - Done when: `apply` writes the same set the dry run listed, and signed-out house search returns houses.
- [x] **B1 step 6. Clear the stored auto-pay flags.** Status: done 2026-12-04: 0 guests with
      `autoPayEnabled == true`; nothing to clear.
  - Where: Firestore console → `guests`, filter `autoPayEnabled == true`.
  - Steps: go-live [C4b](manual-tasks/2026-11-22-launch-go-live.md#c4b-clear-the-stored-auto-pay-flags-m7-287).
  - Done when: the filter returns nothing.
- [x] **B1 step 7 (S8). TTL policies for `rateLimits` and `connectRefreshTokens`.** Status: done 2026-12-04: both
      `expireAt` policies enabled; `gcloud firestore fields ttls list` showed both `ACTIVE` on 2026-12-05.
  - Where: two `gcloud firestore fields ttls update expireAt …` commands.
  - Steps: go-live
    [C5b](manual-tasks/2026-11-22-launch-go-live.md#c5b-ttl-policies-on-the-server-only-expiring-docs-after-c3).
  - Done when: `gcloud firestore fields ttls list` shows both policies `ACTIVE`.
  - Both policies are also committed in `regroup/mobile/firebase/firestore.indexes.json` (2026-12-19), so
    `deploy:indexes` keeps them and a fresh project gets them.
- [x] **Document links IAM grant.** Status: **done** (plan §3: the token-creator grant is present, MS-11). Go-live
      [C7](manual-tasks/2026-11-22-launch-go-live.md#c7-let-the-functions-account-sign-document-links) needs no rerun.

## Phase 3. Right after the deploy

Same sitting as Phase 2, so no Stripe event or setting goes live before the code that handles it.

- [x] **M2 (a, d). Webhook events on the live endpoints.** Status: done 2026-12-04, by the Stripe API:
      `stripeEvents` (`we_1UNgxzKsstp3aqoPyxhYJkuY`) has all 16 runbook events, the Connect endpoint
      (`we_1UNgzIKsstp3aqoPeAGheDy3`) has `account.updated`, `account.application.deauthorized` and `payout.failed`,
      both on `2026-01-28.clover`; the last 30 live events have no pending webhooks, and no webhook errors since the
      deploy.
  - Where: Stripe Dashboard (live) → Developers → Webhooks.
    - `stripeEvents` endpoint: add `customer.subscription.created`, `customer.subscription.trial_will_end`,
      `invoice.payment_action_required`, `charge.dispute.funds_withdrawn` and `refund.failed`.
    - Connect endpoint `handleStripeConnectWebhook`: add `payout.failed`. A house's payout fails on its connected
      account, and Stripe sends a connected account's events only to a Connect endpoint (handled at
      `functions/src/webhooks/stripeWebhook.ts:2109`).
  - Steps: plan M2 and Update 2026-12-03; billing runbook RG-P0-1 step 5a (the full event list); go-live
    [A3](manual-tasks/2026-11-22-launch-go-live.md#a3-stripe-dashboard-settings-m3-m4) steps 1 and 2 (the clicks).
  - Done when: `stripeEvents` subscribes to every event in the 5a table except `payout.failed` (see "Where the
    runbooks disagree", item 4), the Connect endpoint has `account.updated`,
    `account.application.deauthorized` and `payout.failed`, and both are on API version `2026-01-28.clover`.
- [ ] **M2 (b). Customer Portal configuration, Switch plans OFF.** Status: open (owner; Dashboard only, not done
      in the 2026-12-04 run).
  - Where: Stripe Dashboard (live) → Settings → Billing → Customer portal.
  - Steps: go-live [A3](manual-tasks/2026-11-22-launch-go-live.md#a3-stripe-dashboard-settings-m3-m4) step 3, except
    **Switch plans: off** (plan M2b overrides A3's "either off, or on").
  - Done when: payment method, invoices and cancel are on, Switch plans is off, and `stripe billing_portal
configurations list --live` returns one default configuration.
- [ ] **M2 (c). End dunning within one billing period.** Status: open (owner; Dashboard only).
  - Where: Stripe Dashboard (live) → Billing settings, what happens after the final failed retry.
  - Steps: plan M2 (c).
  - Done when: a subscription whose last retry fails stops within one billing period.
- [ ] **M2 (e), runbook 6b. Stripe-hosted confirmation link for 3-D Secure renewals.** Status: open (owner;
      Dashboard only).
  - Where: Stripe Dashboard (live) → Billing settings → payments that require confirmation: turn on "Send a
    Stripe-hosted link for customers to confirm their payments when required" and "Send reminders if payment
    confirmation isn't completed".
  - Steps: billing runbook RG-P0-1 step 6b.
  - Done when: both settings are on.
- [ ] **M2 (f), runbook 5c. Smart Disputes auto-respond OFF.** Status: open (owner; Dashboard only, both pages).
  - Where: Stripe Dashboard (live) → Settings → Payments → Disputes (auto-respond off), and Settings → Connect →
    Disputes (auto-respond default off; connected accounts may not turn it on).
  - Steps: billing runbook RG-P0-1 step 5c.
  - Done when: both pages show auto-respond off, and connected accounts can't change it. Stripe takes one answer per
    dispute; ours is the neutral ledger.
- [ ] **Runtime config and scheduler check (runbook 6, 6b).** Status: scheduler part done 2026-12-04:
      `abandonedCheckoutSweep` (`30 4 * * *`), `refundPaybackRetry` (`25 * * * *`) and `submitPaymentDisputeEvidence`
      (`40 * * * *`) are ENABLED. The runtime-environment check isn't recorded yet.
  - Where: Firebase console → Functions → a function's environment; `gcloud scheduler jobs list --project
phoenix-cleanhouse`.
  - Steps: billing runbook RG-P0-1 steps 6 and 6b.
  - Done when: the runtime shows `TIER_BILLING_ENABLED=true`, `CONNECT_BASE_URL` and the price IDs, and the scheduler
    lists the `abandonedCheckoutSweep` job.
- [ ] **M7, runbook C7b. Cancel the 7 legacy subscriptions.** Status: open (owner). Can't be undone. `legacy:cancel`
      refuses the full secret key by design; it needs the owner's restricted `rk_live_` key.
  - Where: a restricted live key (Subscriptions: Write), then `npm run legacy:cancel` (dry run) and `-- --apply
--ids=… --record=$HOME/.config/regroup-launch/legacy-cancel.json` from `regroup/functions`. Revoke the key after.
  - Steps: go-live [C7b](manual-tasks/2026-11-22-launch-go-live.md#c7b-cancel-the-legacy-subscriptions-m7);
    [data-recovery.md](data-recovery.md#canceling-the-legacy-subscriptions-launch).
  - Done when: `--apply` prints `Canceled (7)`, and listing subscriptions on either legacy price returns nothing.
  - Needs: B1 step 1 (the new webhook code handles the cancellations).
- [ ] **M7, runbook C7c. Refund every invoice of the legacy subscription that billed.** Status: open (owner; the
      total needs the owner's approval).
  - Where: Stripe Dashboard (live) → Customers → the customer → Payments → Refund, one by one; the record file.
  - Steps: go-live
    [C7c](manual-tasks/2026-11-22-launch-go-live.md#c7c-refund-the-legacy-subscription-that-billed-m7). It stops after
    step 2 until the owner approves the count and total.
  - Done when: the record lists as many refunds as were counted, and their amounts add up to the total.
  - Needs: C7b; the refund-receipt decision (Phase 1).

## Phase 4. Monitoring and alerts

- [x] **M4. Alerts on the money paths.** Status: done 2026-12-04: 7 policies on
      `notificationChannels/5730783103993915573` ("Regroup ops email").
  - Policies (ids):
    - refund payback overdue `4570296912032030969`;
    - `abandonedCheckoutSweep` failed `9794883212951122601`;
    - `refundPaybackRetry` failed `11644051181834212489`;
    - money-path errors `8432691689473442550`: `rentcharges`, `scheduledrentcollection`, `stripeevents`,
      `handlestripeconnectwebhook`, `createpaymentintent`, `refundrentpayment`, `submitpaymentdisputeevidence`,
      `createoperatorsubscription`, `weeklytransfers`, and their scheduler jobs;
    - email send failed `8432691689473442435` (the `util/email.ts:61` message, "email delivery failed", "invitation
      email not sent");
    - `rentCharges` not running `7517917921654081803`: metric absence for 3 hours on the log-based metric
      `regroup_rentcharges_scheduler_attempts` (see "Where the runbooks disagree", item 16);
    - the existing account-deletion policy.
  - Every log filter excludes the callable framework's `Invalid request, unable to process` (scanner GETs that started
    right after the deploy).
  - Where: Google Cloud console → Monitoring → Alerting and Logging → Logs Explorer, project `phoenix-cleanhouse`.
  - Steps: go-live [C9](manual-tasks/2026-11-22-launch-go-live.md#c9-alerts-on-the-money-paths-m10-the-ops-half) (a
    notification channel, a log alert, a job-absence alert); [rent-collection-alerts.md](rent-collection-alerts.md)
    (the rent-collection signals). Cover everything the plan names:
    - errors from `rentCharges`, `scheduledRentCollection`, `stripeEvents`, `handleStripeConnectWebhook`, and the
      email-send error (plan M4);
    - `refund_payback.overdue` (severity ERROR, from `refundPaybackRetry`: a payback owed for more than 3 days; top up
      the platform balance);
    - failed runs of `abandonedCheckoutSweep` and `refundPaybackRetry` (Update 2026-12-03).
  - Done when: each signal above has a policy on a channel someone reads, and Monitoring → Alerting lists them.

- [ ] **C10. Sentry: projects, scrubbers and DSNs (S11, S15).** Status: open (owner; the 2026-12-04 run had no
      Sentry access). The mobile project's three toggles come first.
  - Where: Sentry, the organization that holds the mobile project (DSN id `4306202`).
  - Steps: go-live
    [C10](manual-tasks/2026-11-22-launch-go-live.md#c10-sentry-for-the-website-and-the-functions-s11);
    [environment-and-secrets.md, Owner steps (S11)](environment-and-secrets.md#owner-steps-s11).
    1. **Mobile project first, before the store build:** Settings → Security & Privacy → Data Scrubber, Use Default
       Scrubbers and Prevent Storing of IP Addresses all on. It is the only scrubber native crash reports pass through.
    2. Create `regroup-web` and `regroup-server`, with the same three settings.
    3. Commit the DSNs in one PR (a config change, not code), then redeploy the functions and the website.
    4. On the machine that archives the store builds, set up the source-map upload
       ([Mobile source maps](environment-and-secrets.md#mobile-source-maps-and-debug-symbols-ao-u8)).
  - Done when: the three settings are on in all three projects; any function's environment lists `SENTRY_DSN`; the iOS
    archive log has no "source map upload skipped" line.
  - Needs: step 1 before Phase 7's builds; step 3 after B1.

## Phase 5. Verification

- [ ] **B2 (a). The publishable keys belong to Regroup's account.** Status: open (§5 open question: who owns
      `pk_live_7a…`). Highest-risk check: a wrong key fails every web checkout after a healthy-looking deploy.
  - Where: Stripe Dashboard (live) → Developers → API keys on `acct_1GfryQKsstp3aqoP`.
  - Steps: plan B2 (a); go-live
    [A4](manual-tasks/2026-11-22-launch-go-live.md#a4-check-the-publishable-keys-and-webhook-signing-secrets-b3b-b3c)
    step 1.
  - Done when: the key in `regroup/web/src/environments/environment.prod.ts` and the mobile release key exported for the
    store build are both listed there. If not: swap the key and redeploy the web.
  - Needs: nothing; read-only, can run any time. At the latest before the store build.
- [ ] **B2 (b). The webhook signing secrets match (runbook C8).** Status: open; run after C7b and C7c. (2026-12-04:
      the last 30 live events had no pending webhooks, and no webhook errors since the deploy.)
  - Where: `stripe get /v1/events --live -d type=customer.subscription.deleted -d limit=10`, and the same for
    `charge.refunded`.
  - Steps: plan B2 (b); go-live [C8](manual-tasks/2026-11-22-launch-go-live.md#c8-the-webhook-secret-check).
  - Done when: C7b's and C7c's events show `pending_webhooks: 0` and the `stripeEvents` log has no signature error. The
    Connect secret is proved by the first house's `account.updated` in B6.
  - Needs: C7b and C7c.
- [ ] **B2 (c). A real invitation reaches an outside inbox.** Status: open.
  - Where: the app, as an operator; a phone with an inbox outside the domain.
  - Steps: plan B2 (c).
  - Done when: the email arrives (not in spam) and opens the invite on the phone. SendGrid delivery and the missing
    DMARC record are unverified until this passes.
  - First: `_dmarc.regroup-app.com` has no TXT record (`launch:check`, 2026-12-06). Add one at the DNS host, e.g.
    `v=DMARC1; p=none; rua=mailto:<a mailbox you read>` to start, so the invitation is less likely to land in spam.
- [ ] **RG-P0-2. 3-D Secure at checkout and on Reactivate (test mode).** Status: open.
  - Where: the deployed web in test mode, cards `4000 0025 0000 3155` (checkout) and `4000 0027 6000 3184`
    (Reactivate).
  - Steps: billing runbook
    [RG-P0-2](../launch-readiness/billing-go-live-runbook.md#rg-p0-2--real-money-end-to-end-verification-blocks-charging-anyone),
    the "3-D Secure" row.
  - Done when: the bank prompt appears in both flows; "Complete" starts the trial or reactivates, "Fail" bills nothing.
- [ ] **RG-P0-2. The other test-mode rows.** Status: open in the runbook (unticked; its "record the date" line is
      blank). The plan names only the 3-D Secure row as an owed manual check (see "Where the runbooks disagree" below).
  - Where: test mode, the cards each row names.
  - Steps: billing runbook RG-P0-2: failed refund (`4000000000005126`), rent dispute (`4000000000000259`), dispute
    evidence, idempotency spot-check.
  - Done when: each row passes, and the date and Stripe test IDs are recorded in the runbook.
- [ ] **DEVS-027. Shared phone after logout (M8).** Status: open.
  - Where: one phone, two accounts, on the staging build.
  - Steps: [coverage-matrix.md](../../mobile/docs/e2e/coverage-matrix.md) row DEVS-027.
  - Done when: after A logs out and B logs in, a push to A shows nothing for B, and A's other device still gets it;
    also with the phone offline during A's logout.
- [ ] **DEVS-028. Android rent push with the app open (S16).** Status: open.
  - Where: an Android phone signed in as the house owner, app in the foreground, staging build.
  - Steps: [device pass §3](manual-tasks/2026-11-06-rn-0.88-merge-device-pass.md#3-push-notifications) item 4.
  - Done when: the rent push shows on `default-channel-id` and a tap opens the Payment Dashboard.
- [ ] **Push taps (#340, #345).** Status: open. Maestro can't tap Notification Center.
  - Where: a phone or simulator, signed in, notifications allowed.
  - Steps: [#345, "Owner manual tap test"](https://github.com/marcusk639/recovery-platform/pull/345) steps 1 to 8,
    warm and cold; [#340](https://github.com/marcusk639/recovery-platform/pull/340) "Device test incomplete" (the
    warm staff tap and the signed-out tap).
  - Done when: each tap opens the expected screen for the expected house, or nothing for the wrong account.
- [x] **#366. Evidence upload as a manager, on a deployed project.** Status: done 2026-12-06 on `regroup-e2e`, by
      `npm run e2e:staging-dispute-evidence` (`regroup/e2e`), 13 of 13 checks passed, twice: the manager's upload is
      accepted (200) through the deployed rules' two cross-service reads, attach succeeds, and the list shows it as
      will be sent; a peer leader, an outsider, an overwrite, a wrong type, an oversize file and a submitted dispute are
      refused; the script deleted everything it created. Staging's rules already matched `main` and its Storage IAM
      grant was in place. Rerun it after any change to the evidence rules (not between :32 and :50 UTC, the hourly
      evidence job's window).
  - Where: a deployed non-production project (staging, `regroup-e2e`), after its rules deploy and the Storage IAM
    grant there; a manager account of a house with a pending rent dispute.
  - Steps: [#366](https://github.com/marcusk639/recovery-platform/pull/366) test plan ("Owed");
    [rent-refunds-and-disputes-runbook.md](rent-refunds-and-disputes-runbook.md#files-house-staff-attach-to-a-rent-dispute).
  - Done when: the manager's upload is accepted and listed as "will be sent". The emulator doesn't enforce production's
    two-document read limit, which is what this checks.

## Phase 6. Legal (B3)

Start now; it has no deploy dependency and blocks the store submission.

- [ ] **B3. Publish a final, accurate privacy policy.** Status: open.
  - Where: legal review; the policy source `regroup/web/src/app/components/terms/privacy-policy/terms.ts` (copy change,
    then a web deploy); the URL `https://regroup-app.com/privacy-policy`.
  - Steps: plan B3; go-live
    [B2](manual-tasks/2026-11-22-launch-go-live.md#b2-privacy-policy-and-claims-b8-the-legal-half).
  - Done when: the "working draft for legal review" line is gone; the policy names medications, drug tests, documents,
    photos and location; it lists SendGrid, Google Maps, recovery-api and Sentry; its retention claims match the code;
    it names the product Regroup; legal has approved it and it is live.
  - Needs: the owner's answer to §5 "Is a Google Cloud BAA in force, and does the 'not PHI' framing stand?".

## Phase 7. Store builds and submission (B5, RG-P0-3)

- [ ] **RG-P0-3. Apple accounts and records.** Status: open. Start now.
  - Where: Apple Developer portal and App Store Connect, bundle id `com.rats.dev`.
  - Steps: billing runbook
    [RG-P0-3](../launch-readiness/billing-go-live-runbook.md#rg-p0-3--app-store-submission-ops-only-no-code-change).
  - Done when: the App ID, the app record, the distribution certificate and profile exist, and the production APNs key
    is uploaded to Firebase.
- [ ] **B5. Play app-signing fingerprint into the app links.** Status: open; owner input still needed (2026-12-04:
      `regroup/app-links.json` still holds `<OWNER: Play app-signing SHA-256>`, and the production web build warns
      that Android App Links won't verify). A one-line config commit.
  - Where: Play Console → Setup → App signing (`com.regroup.app`); replace the placeholder in `regroup/app-links.json`;
    then rebuild and redeploy the web (`cd web && npm run build`, `firebase deploy --only hosting,functions:web:ssr`).
  - Steps: go-live [B1](manual-tasks/2026-11-22-launch-go-live.md#b1-app-links-the-play-fingerprint-b5);
    `regroup/web/docs/deploy-and-staging.md` (universal-link files).
  - Done when: the web build no longer prints the placeholder warning, and `node scripts/check-app-links.mjs
https://regroup-app.com --project phoenix-cleanhouse` passes with assetlinks naming `com.regroup.app` and the
    SHA-256. Until then Android invite links open the web page.
  - Needs: an approved Play account; B1 step 4. Must be live before the Android store release.
- [ ] **B5. Device pass.** Status: open (0 of 25 DEVS rows recorded).
  - Where: physical iPhone and Android phone.
  - Steps: go-live [Part E](manual-tasks/2026-11-22-launch-go-live.md#part-e--store-builds-b7) step 1;
    [device runbook](manual-tasks/2026-11-11-rn-0.88-device-runbook.md); record rows in
    [coverage-matrix.md](../../mobile/docs/e2e/coverage-matrix.md).
  - Done when: every DEVS row has a result. Android links stay a fail until the fingerprint above is live.
  - Needs: B1 (the pass signs in to production).
- [ ] **B5. Build and upload.** Status: open.
  - Where: `npm run check:env:release` (with the confirmed `pk_live` exported); Xcode archive of `rats` (Release);
    `./gradlew bundleRelease` signed with the upload key.
  - Steps: go-live [Part E](manual-tasks/2026-11-22-launch-go-live.md#part-e--store-builds-b7) steps 2 and 3.
  - Done when: App Store Connect accepts the iOS 1.54 (41) upload with no ITMS-90683, the archive's `aps-environment` is
    `production` (AA-11), and Play's internal track has Android 0.56 (40).
  - Needs: B2 (a); C10 step 1 and the source-map setup; B4 (done, #336).
- [ ] **B5. Store answers and review notes.** Status: open.
  - Where: App Store Connect (App Privacy, age rating, privacy URL, review notes); Play Console (Data safety, content
    declarations, privacy URL, delete-account URL).
  - Steps: go-live [B3](manual-tasks/2026-11-22-launch-go-live.md#b3-store-listings-b7-the-owner-track);
    [2026-11-22-app-privacy-answers.md](manual-tasks/2026-11-22-app-privacy-answers.md).
  - Done when: App Privacy and Data safety match the policy, add the IDFA and Advertising ID questions (AS-U4), and keep
    "Linked to the user: No" for Sentry (owner, 2026-12-02); the review notes give the demo account, the 3.1.3(e)
    argument for rent, and that plans are bought in the browser; Play has `https://regroup-app.com/delete-account` as
    the delete URL (§5 open question; the page works after B1 step 4).
  - Needs: B3.
- [ ] **B5. Pass review in both stores.** Status: open.
  - Done when: both builds are approved. Don't release them to the public before B6.

## Phase 8. Go live

- [ ] **B6. Live smoke test of both money paths.** Status: open. Use your own live card and bank.
  - Where: regroup-app.com and a TestFlight or Debug build on production; the sales switch.
  - Steps: plan B6 (the full sequence); billing runbook RG-P0-2 (the live rows: subscribe, Connect, rent, refund,
    refund from the app).
  - Done when: open the switch; a Starter monthly plan reaches `trialing`; the house connects to Stripe and
    `stripeStatus` becomes `active`; a $1 rent payment lands with the right fee and transfer; its refund puts the rent
    back and reverses the refund less the margin; the plan is canceled; the switch is closed again. No errors in the
    `stripeEvents`, `handleStripeConnectWebhook` or `createPaymentIntent` logs.
  - Needs: B1, B2, a production-backend build from B5, M2, M7.
- [ ] **B7. Open sales.** Status: open.
  - Where: `cd regroup/functions && npm run switch:set -- --switch=sales --value=true` (dry run), then `--apply`.
  - Steps: plan B7; billing runbook RG-P0-1 step 7; go-live
    [Part D](manual-tasks/2026-11-22-launch-go-live.md#part-d--open-sales-b4).
  - Done when: `getTierCatalog` returns `salesOpen: true`, and a signed-out visitor sees prices on
    regroup-app.com/pricing.
  - Needs: B6 passed; the new builds are live in the stores.
- [ ] **Minimum app version, per platform.** Status: open.
  - Where: `npm run switch:set -- --switch=minVersion --platform=<ios|android> --value=<version>`, dry run then `--apply`.
  - Steps: go-live [Part F](manual-tasks/2026-11-22-launch-go-live.md#part-f--minimum-app-version-spec-5-step-106).
  - Done when: an older build shows "Update required" and the new build opens.
  - Needs: that version is downloadable in that store. Set earlier, it locks everyone out.

## Phase 9. After launch

- [ ] **Daily support for refunds and disputes.** Status: ongoing from B7.
  - Where: `admin@regroup-app.com`, the Stripe Dashboard, the logs.
  - Steps: [rent-refunds-and-disputes-runbook.md](rent-refunds-and-disputes-runbook.md#daily-what-to-look-at).
  - Done when: n/a; daily.
- [ ] **S14. Resident-cap races.** Status: open, after launch (owner, 2026-12-02). Engineering, not a manual task;
      listed so it isn't lost.
- [x] **Remove the two live-only `na-meetings (day, gehoash)` indexes.** Status: done 2026-12-05: `CICAgJim14AK`
      (`day, gehoash`) and `CICAgJjmiJEK` (`gehoash, day`) deleted with `gcloud firestore indexes composite delete`; no
      code references `gehoash`, and 30 composite indexes remain.
- [ ] **Check the first run of the rewritten `weeklyTransfers` (#371).** Status: open; the first run on the new code
      is Sunday 2026-12-06 08:00 UTC.
  - Where: Logs Explorer, project `phoenix-cleanhouse`, function `weeklytransfers`; Firestore → `week-summaries`.
  - Done when: the run logs `weekly_summaries.done` with `failed: 0` and no `weekly_summaries.resident_failed`, and
    every active resident with a house has a summary for the week that ended (all zero if they logged nothing). If any
    resident failed, the run fails and the money-path alert fires; nothing reruns it, so fill that week from `regroup/functions`
    with `npm run weekly:summaries -- --at <ISO time inside that week>` (a dry run that counts the residents), then
    the same command with `--apply`.
- [ ] **Dispute evidence files: a Storage lifecycle rule.** Status: open (#366 "L2": files are never deleted; "a
      lifecycle rule is a follow-up for the owner").
- [ ] **Open owner questions not needed for launch** (§5): whether operators must be told card rent nets about 3.65% + 30¢ less; whether subscription pushes should carry the recipient's uid; how to repay a legacy refund that
      fails later; whether mobile's delete-account copy should match the web's.

## Verification

Launch is ready when:

- [ ] `npm run launch:check` (from `regroup/e2e`, with `gcloud` signed in, `STRIPE_LAUNCHCHECK_KEY`,
      `STRIPE_WEBHOOK_READ_KEY_PRODUCTION` and `SENTRY_READ_TOKEN` set) reports no FAIL and no SKIP. The sales-switch INFO line reads open only after B7.
- [ ] Every task in Phases 1 to 8 reads done, or the owner has recorded why it is skipped.
- [ ] B6 passed, with its date recorded in the billing runbook's RG-P0-2 line.
- [ ] `getTierCatalog` returns `salesOpen: true`, and the new builds are live in both stores.
- [ ] Monitoring → Alerting lists the M4 policies, and Sentry shows production events from web and functions.

## Rollback

- **Functions, rules, hosting:** plan B1 "Rollback" (Cloud Run revision traffic, Rules history, Hosting release
  history) and go-live [Rollback](manual-tasks/2026-11-22-launch-go-live.md#rollback).
- **Sales:** `switch:set -- --switch=sales --value=false --apply` closes checkout at once.
- **Minimum version:** `--value=none` lets blocked users back in.
- **Not undoable:** the demo claim (B1 step 0), the house-listings backfill (step 5), the auto-pay flag changes (step
  6), the legacy cancellations (C7b) and refunds (C7c). Data comes back only from S7's backup or PITR (7 days); see
  [data-recovery.md](data-recovery.md#recovering).

## Notes & Gotchas

- **Never `read -p` a secret in zsh.** It stores an empty value. Use `read -rs "var?prompt"` (go-live Notes).
- **Use the deploy command in `functions/docs/deploy.md`** (plan B1). The old "Deploy order step 2" text in
  `regroup/CLAUDE.md` omitted `env:write` and `stripe:verify-live`; that order, now in
  `docs/technical/activity-disputes.md`, points to the same command.
- **The #145 `migrate:house-roles` and #141 `backfill:dispute-identity` steps are skipped on purpose** (plan B1:
  existing houses are test data, owner 2026-11-27).
- **Plan B1 step 3 (indexes) is step 0b here,** as the plan itself says ("done in step 0b").

## Where the runbooks disagree

Found while writing this checklist (2026-12-04) and not yet fixed in the source docs. This checklist follows the plan
where it speaks; the rest are open for the owner.

1. **Index order.** Plan B1 step 0b and billing runbook step 5: indexes before the functions. Go-live Part C runs C3
   (functions), C4 (rules), then C5 (indexes). Followed: the plan.
2. **When to change the webhook events.** Plan M2: right after B1, so nothing goes live before its code. Go-live A3
   puts them in Part A, "before any deploy", and calls it safe. Followed: the plan.
3. **Customer Portal plan switching.** Plan M2 (b): Switch plans OFF. Go-live A3: "either off, or on with only the 12
   Regroup tier prices". Followed: the plan.
4. **Which endpoint gets `payout.failed`.** Plan M2 (a) and go-live A3: the Connect endpoint. Billing runbook 5a's table
   lists it on the platform `stripeEvents` endpoint and gives the Connect endpoint only two events (plan §6 already
   flags this). The code settles it: a house's payout is a connected account's event, which reaches only the Connect
   endpoint, where `handleStripeConnectWebhook` handles it (`stripeWebhook.ts:2109`). Confirmed during the 2026-12-04
   deploy. Followed: the plan. The 5a table needs correcting.
5. **Event lists.** Go-live A3 expects `stripeEvents` to end with 14 events; billing runbook 5a now lists 16 (15 without `payout.failed`), including
   `charge.dispute.funds_withdrawn` and `refund.failed`, which A3 doesn't add.
6. **Web deploy command.** Plan B1 step 4: `firebase deploy --only hosting,functions:ssr`. Billing runbook 5b and
   `web/AGENTS.md`: `functions:web:ssr` (the web functions are codebase `web`). Go-live C6 and environment-and-secrets
   S11 step 4: `npm run deploy`, which runs the local firebase-tools 8.2.0 that `web/AGENTS.md` says not to use.
   Followed: `web/AGENTS.md`.
7. **The webhook secret check (B2 b).** The plan's read-only check (events show `pending_webhooks: 0`). Go-live A4 step
   2, which C8 runs, uses the Dashboard's "Send test webhook". Followed: the plan, with A4's log query as the backup.
8. **Open sales vs store builds.** Go-live Part D (open sales) comes before Part E (store builds). Plan B7 opens sales
   only after B6 and after the new builds are live. Followed: the plan.
9. **Alert coverage.** Plan M4 and Update 2026-12-03 name the email-send error, `refund_payback.overdue`,
   `abandonedCheckoutSweep` and `refundPaybackRetry`; go-live C9's query and policies cover none of them (and add
   `weeklytransfers` and `createoperatorsubscription`). Followed: both lists.
10. **RG-P0-2 test-mode rows.** The plan names only 3-D Secure as an owed manual test-mode check; the billing runbook
    leaves the failed-refund, dispute, evidence and idempotency rows unticked with no recorded run. Unclear whether the
    payment suite (#358, #360) counts for them.
11. **Phone sign-in (go-live A5).** An owner step in the go-live runbook that the 2026-11-27 plan doesn't list as done
    or open.
12. **Stale details in billing runbook RG-P0-3.** It gives the store version as 1.53 (40) (now iOS 1.54 (41), #336) and
    says to publish `docs/operations/legal/privacy-policy.md`, while plan B3 names the web page source
    `privacy-policy/terms.ts`.
13. **Go-live runbook framing.** Its header still points at the 2026-11-21 plan, and it lists C7 (document-link IAM) as
    a step although plan §3 records the grant as present.
14. **`--force` on a non-interactive functions deploy** (found 2026-12-04). The plan's B1 step 1 and
    the functions deploy docs gave `firebase deploy --only functions` without it, and the #141 + #145 "Deploy order" step 2
    (`docs/technical/activity-disputes.md`)
    says not to pass `--force` blindly. A non-interactive deploy needed it for the retried triggers. With Cloud Build/Run 429
    quotas, check each function's state afterwards.
15. **The Storage grant prompt (runbook 5d)** (found 2026-12-04). The billing runbook and #366 say `npm run
deploy:rules` asks to grant the "Firebase Rules Firestore Service Agent" role. A non-interactive deploy didn't ask;
    the role had to be granted with `gcloud`.
16. **The `rentCharges` absence alert's metric** (found 2026-12-04). Go-live C9 step 4 names
    `scheduler.googleapis.com/job/attempt_count`, which doesn't exist in `phoenix-cleanhouse` (404; the project has no
    Cloud Scheduler metric descriptors). The live alert uses the log-based metric
    `regroup_rentcharges_scheduler_attempts`, filter `resource.type="cloud_scheduler_job" AND
job_id="firebase-schedule-rentCharges-us-central1" AND
jsonPayload."@type"="type.googleapis.com/google.cloud.scheduler.logging.AttemptFinished"`. C9 also has no
    email-send alert, which plan M4 names (see item 9).
