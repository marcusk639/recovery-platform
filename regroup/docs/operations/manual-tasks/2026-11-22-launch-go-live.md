# Regroup go-live: the manual steps

The owner's steps for the launch-readiness backlog in
`docs/launch-readiness/plan-regroup-recovery-api-2026-11-21.md` (B1–B8 and the manual MUST-FIX items).
The code items are in their own PRs. This document covers what only a person with console, store or
legal access can do, in the order it has to happen.

## Context

- **Production can't take a payment today.** Its functions are bound to `STRIPE_SECRET_KEY@3`, a key for
  the "Homegroups App" Stripe account, not Regroup's `acct_1GfryQKsstp3aqoP`. Version 7 (Regroup's key)
  exists since 2026-11-22, but only a redeploy binds it.
- **Production runs `main` as of 2026-11-11.** It lacks P4a billing (#254), #160, documents, Mark
  Resolved, the rules and indexes the new app needs, `CONNECT_BASE_URL` (without it Connect onboarding
  throws), and the web hosting `/connect` rewrites.
- **Live Stripe already done (2026-11-22):** six annual prices created, 12 duplicate monthly prices
  archived. See `docs/launch-readiness/stripe-live-config-log-2026-11-21.md`.
- **The deploy freeze** in `docs/superpowers/plans/2026-11-06-regroup-launch-roadmap.md` holds until the
  owner lifts it. Nothing in Part C runs before that.

## Prerequisites

- **Merged to `main`:**
  - #285, deploy safety (functions `ignore` list, `env:write`, preflight refusal, `stripe:verify-live`).
    Until it merges, `env:write` and `stripe:verify-live` don't exist on `main`;
  - #286, invite links and the sign-up Privacy link (B5 code, B8 link). It overlaps P5 Tasks 3, 4
    and 6 (#281), which replace the `/redirect` email links with https app links. Merge one of the
    two, not both halves blindly;
  - the link-out checkout (B6): P5 Tasks 9–11 (#281), implemented on `feat/regroup-launch-p5`;
  - #287, which drops the auto-pay switch nothing honours (M7) and reports render crashes to Sentry
    (M10, the app half). C4b clears the stored flags;
  - #288, which removes the 2FA screen (M11). A5 turns off the phone sign-in it left behind;
  - #289, which makes guest Stripe billing ids server-only. Its rules ship in C4;
  - #292, which delivers a house's failed payout to its admins (S1). A3 step 2 is its Dashboard half.
- **Tools:**
  - `firebase-tools` from npm (`npm i -g firebase-tools`), not Homebrew's;
  - `gcloud`, signed in as an owner of `phoenix-cleanhouse`;
  - the Stripe CLI, switched to Regroup live with `stripe switch acct_1GfryQKsstp3aqoP --live`.
- **A clean worktree at the merged `main`:**
  ```bash
  git -C ~/dev/recovery-platform fetch origin
  git -C ~/dev/recovery-platform worktree add ~/dev/rp-golive origin/main
  cd ~/dev/rp-golive/regroup
  ```

## Steps

### Part A — Now, before any deploy (minutes each)

#### A1. Remove the contact data from the public repository (M1)

**Where:** a branch off `main`.

`regroup/scripts/regroup_feedback_mailmerge.csv` (238 rows) and `regroup/scripts/test.csv` (17 rows)
hold email addresses and first names, and have been public since the first commit (`8e36c372`).

**Merge #291**, which removes both files and the mail-merge send logs in `regroup/scripts/logs/`
(they name the same recipients), and gitignores all three.

Then decide:

- **History:** removing the files leaves them in history. A rewrite (for example `git filter-repo --path
regroup/scripts/regroup_feedback_mailmerge.csv --path regroup/scripts/test.csv --path regroup/scripts/logs --invert-paths`) needs
  a force-push of `main` and every open branch rebuilt. GitHub keeps cached views until GitHub Support
  purges them.
- **Notice:** whether the people listed need telling.

**Expected result:** none of those files is on `main`.

#### A2. Rotate the key in the local commit `e0d94a63` (M2)

`e0d94a63`, on the local-only branch `feat/regroup-tier-billing`, adds `recovery-api/scripts/service-key.json`.

1. Confirm it was never pushed: `git branch -r --contains e0d94a63` should print nothing. (It printed
   nothing on 2026-11-24. Rotate anyway: the file sat in a local clone.)
2. Find the key's id: `git show e0d94a63:recovery-api/scripts/service-key.json | grep private_key_id`.
   That prints only the id, not the key.
3. Console → IAM & Admin → Service accounts (project `recovery-platform-e6cb3`) → that account → Keys →
   delete the key with that id.
4. Delete the branch: `git branch -D feat/regroup-tier-billing`.

**Expected result:** the key id is gone from the account's key list.

#### A3. Stripe Dashboard settings (M3, M4)

**Where:** dashboard.stripe.com, account **regroup-app.com**, **live mode**.

1. **Webhook events.** Developers → Webhooks → the endpoint ending `…/phoenix-cleanhouse.cloudfunctions.net/stripeEvents`
   (`we_1UNgxzKsstp3aqoPyxhYJkuY`) → ⋯ → Update details → Select events. Keep the existing 11 and add:
   - `customer.subscription.created`
   - `customer.subscription.trial_will_end`
   - `invoice.payment_action_required`
2. **Connect webhook event (S1, #292).** Developers → Webhooks → the endpoint ending
   `…/handleStripeConnectWebhook` (`we_1UNgzIKsstp3aqoPeAGheDy3`) → ⋯ → Update details → Select events.
   It listens to connected accounts and has only `account.updated` and `account.application.deauthorized`
   (read 2026-11-22). Add **`payout.failed`**, so a house's failed bank payout reaches its admins. It's safe
   before the deploy: today's code answers an unhandled event with 200.
3. **Customer Portal.** Settings → Billing → Customer portal:
   - **Payment methods:** allow customers to update.
   - **Invoice history:** on.
   - **Cancellations:** allow, at the end of the billing period.
   - **Subscriptions → Switch plans:** either off, or on with only the 12 Regroup tier prices (the six
     monthly `price_1TkbS*` and the six annual `price_1UeYj*` in `regroup/scripts/stripe-prices.env`).
   - Business information: the support email, plus the privacy policy and terms URLs
     (`https://regroup-app.com/privacy-policy`, `https://regroup-app.com/terms`).
   - **Save.**

**Expected result:**

- the `stripeEvents` endpoint lists 14 events, and the Connect endpoint 3;
- the portal page shows "Active";
- `stripe billing_portal configurations list --live` returns one configuration with `is_default: true`.

#### A4. Check the publishable keys and webhook signing secrets (B3b, B3c)

1. **Publishable keys.** Developers → API keys (live) shows Regroup's `pk_live_…`. It must equal:
   - the web key in `regroup/web/src/environments/environment.prod.ts` (the `stripePublishableKey` line);
   - the mobile release key: the `STRIPE_PUBLISHABLE_KEY` value in the release `BUNDLED_ENV` you build with
     (`regroup/mobile/CLAUDE.md` describes where it comes from).

   If either differs, replace it with Regroup's key before building. A key from the Homegroups App
   account makes every card confirm fail.

2. **Webhook signing secrets.** These checks happen after C3, once the functions are on version 7. For
   each endpoint (`stripeEvents` and the Connect endpoint `handleStripeConnectWebhook`), Developers →
   Webhooks → the endpoint → **Send test webhook**. Then read the function's log:
   ```bash
   gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="stripeevents" AND severity>=WARNING' --project phoenix-cleanhouse --freshness=10m --limit=20
   ```
   A signature error means `STRIPE_WEBHOOK_SECRET` (or `STRIPE_CONNECT_WEBHOOK_SECRET`) isn't that
   endpoint's signing secret. Copy the endpoint's **Signing secret** (Reveal), then add it the same safe
   way as the key:
   ```bash
   read -rs "s?Signing secret: "; echo; printf '%s' "$s" | gcloud secrets versions add STRIPE_WEBHOOK_SECRET --project=phoenix-cleanhouse --data-file=-; unset s
   ```
   Then redeploy `stripeEvents` (`firebase deploy --only functions:stripeEvents --project phoenix-cleanhouse`).

**Expected result:** both test events are logged as handled, with no signature error.

#### A5. Turn off phone sign-in (M11, #288)

**Where:** Firebase console, project `phoenix-cleanhouse` → Authentication → Sign-in method.

The old 2FA screen linked a phone number to each account that used it, as a second sign-in method,
not a second factor. While the Phone provider is on, those accounts can sign in with an SMS code alone,
so a SIM swap is a way in. After #288 no Regroup app signs in by phone (email and password only), so:

1. Read the Phone provider's state. If it's already **Disabled**, there's nothing to do.
2. Otherwise, Phone → **Disable** → Save.

If phone sign-in must stay on for another reason, unlink the phone credential from each affected
account instead (Admin SDK `updateUser(uid, { phoneNumber: null })`) before launch.

**Expected result:** the Phone provider shows **Disabled**.

#### A6. Backups and delete protection (S7)

**Where:** `gcloud`, project `phoenix-cleanhouse`. Do this before the first production write of Part C: the
demo mark, the backfill and the flag clearing can't be undone except from a backup or PITR (7 days).

```bash
gcloud firestore databases update --database='(default)' --delete-protection --project phoenix-cleanhouse
gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d --project phoenix-cleanhouse
```

**Expected result:** `gcloud firestore databases describe --database='(default)' --project phoenix-cleanhouse`
shows `deleteProtectionState: DELETE_PROTECTION_ENABLED`, and `gcloud firestore backups schedules list
--database='(default)' --project phoenix-cleanhouse` lists the daily schedule.

#### A7. Sign in for the scripts, and record the rollback points

1. `gcloud auth application-default login`, as an owner of `phoenix-cleanhouse`. The demo-account mark,
   `switch:set`, the backfill and the predeploy hooks read Firestore with these credentials.
2. Record what is live now, outside the repository, so Rollback has something to return to:
   ```bash
   gcloud functions list --project phoenix-cleanhouse --format='value(name,updateTime)' > ~/.config/regroup-launch/deployed-before.txt
   ```
   Then write down the current release of the Firestore and Storage rules (Firebase console → Firestore /
   Storage → Rules → history) and of Hosting (Hosting → Release history).

**Expected result:** the file lists every deployed function, and the three release names are written down.

### Part B — App links and store prerequisites (start now; outside lead times)

#### B1. App links: the Play fingerprint (B5)

Since #300 the web build writes both app-link files itself, from one source, `regroup/app-links.json`.
Firebase Hosting serves those files instead of the ones it used to generate from the apps registered in
the console. Until the steps below are done, the production `assetlinks.json` is an empty list, so
Android App Links don't verify in production; the build prints a WARNING about it. Until then,
invitees open the app from the web landing page rather than straight from the link. iOS needs nothing
here: its entry (`D8K3FS4HAX.com.rats.dev`) is already in the file.

1. Play Console → Setup → App signing. This page needs the approved Play account (owner track). Copy
   the **app signing** key's SHA-256 certificate fingerprint for `com.regroup.app`.
2. In `regroup/app-links.json`, under `phoenix-cleanhouse` → `android` → `com.regroup.app`, replace
   `<OWNER: Play app-signing SHA-256>` with that fingerprint. The generator refuses anything that isn't
   32 colon-separated hex pairs. You can add the **upload** key's SHA-256 as a second entry. Commit the
   change on a branch and merge it like any other change.
3. Check the generated files before deploying:
   ```bash
   cd regroup/web && node scripts/generate-app-links.mjs --project phoenix-cleanhouse --out /tmp/app-links-check
   ```
   The placeholder WARNING should be gone, and `/tmp/app-links-check/assetlinks.json` should name
   `com.regroup.app` with the fingerprint.
4. Deploy web hosting (C6). Then check what's served:
   ```bash
   cd regroup/web && node scripts/check-app-links.mjs https://regroup-app.com --project phoenix-cleanhouse
   ```

**Expected result:** the check passes. Both well-known URLs return 200 JSON with no redirect, the same
as the generated files, and assetlinks names `com.regroup.app` with the Play app-signing SHA-256.

#### B2. Privacy policy and claims (B8, the legal half)

The live policy (`https://regroup-app.com/privacy-policy`, source
`regroup/web/src/app/components/terms/privacy-policy/terms.ts`) needs these changes before submission:

- **Remove the "working draft for legal review" ending.**
- **Say what the app actually collects:** medication names and doses (the medication log), drug-test
  results, documents and their files, location (house search and check-ins), and contact details.
- **List the processors:** Google Firebase/Cloud, Stripe, SendGrid, Google Maps and Sentry.
- **"HIPAA compliant":** #295 removes the claim from the website (`discover-two`, `work`), since the
  policy already says this data isn't PHI. Put it back only if a Google Cloud BAA covers the services
  holding resident data, and say so in the policy too.
- **Contact domain:** one, `regroup-app.com` (the policy uses `regroup.app`).

Get legal review of the final text. The code PR fixes the app's link, which pointed at `/privacy`, a 404.

**Expected result:** the policy reads as final, and every data type the app collects is named.

#### B3. Store listings (B7, the owner track)

- **App Store Connect:**
  - App Privacy answers matching B2: use the table in
    `regroup/docs/operations/manual-tasks/2026-11-22-app-privacy-answers.md` (#291), which matches the app's
    `PrivacyInfo.xcprivacy`;
  - age rating;
  - the privacy policy URL `https://regroup-app.com/privacy-policy`;
  - in the review notes, a demo operator account with an entitled house.
- **Play Console** (after the account is approved):
  - Data safety answers matching B2 (the same doc's Play section);
  - the app content declarations (health: "no"; it's a recovery-housing tool, not medical);
  - the privacy policy URL;
  - an internal testing track first.

### Part C — The production deploy (after the freeze lifts; one sitting, in order)

Run from the clean worktree's `regroup/` (see Prerequisites). Each step has its own expected result. If
one fails, stop and see Rollback.

#### C0. Secrets exist in Secret Manager, and SendGrid can send

Nine `defineSecret` values are bound to functions. Whether the deploy fails or prompts on a missing one is
unverified for the pinned CLI, so check them first:

```bash
gcloud secrets list --project phoenix-cleanhouse --format='value(name)' | sort
```

The list must include `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`,
`STRIPE_TEST_WEBHOOK_SECRET`, `STRIPE_CONNECT_TEST_WEBHOOK_SECRET`, `STRIPE_CLIENT_ID`,
`SENDGRID_API_KEY`, `GOOGLE_MAPS_API_KEY` and `RECOVERY_PLATFORM_API_KEY`. Add any that is missing with the
safe pattern from A4 (`read -rs`, never `read -p`), or `firebase functions:secrets:set <NAME> --project
phoenix-cleanhouse`. Where each value comes from is listed in
`docs/launch-readiness/billing-go-live-runbook.md` step 3. In particular:

- `STRIPE_SECRET_KEY` must have a version 7 that is Regroup's key (C2 proves it).
- `STRIPE_CONNECT_WEBHOOK_SECRET` is easy to forget: without it the Connect endpoint answers every event
  with 500. Take it from the Connect endpoint's Signing secret (A4 step 2 checks it after C3).
- `RECOVERY_PLATFORM_API_KEY` must equal recovery-api's value.
- The two `*_TEST_WEBHOOK_SECRET` values may be placeholders if no test-mode endpoint points at production.

**SendGrid.** Invitations, confirmations and the contact form all go through it. In the SendGrid account,
check that the sender `admin@regroup-app.com` (or the `SUPPORT_EMAIL` you set in C1) is a verified sender or
domain. Without it SendGrid rejects the mail, and the app only logs it.

**Expected result:** all nine names are listed, and the sender shows as verified.

#### C1. Generate and check the production config

```bash
npm --prefix functions ci
npm --prefix functions run env:write -- --project phoenix-cleanhouse
npm --prefix functions run preflight:billing -- --strict
```

`env:write` writes the gitignored `functions/.env.phoenix-cleanhouse` from `scripts/stripe-prices.env`,
the one reviewed list. It holds all 12 tier price IDs, `CONNECT_BASE_URL`, the rent-fee values and
`TIER_BILLING_ENABLED`.

**Expected result:** the preflight prints `config source: functions/{.env.phoenix-cleanhouse}` and exits 0.

#### C2. Prove the config against live Stripe before deploying

```bash
npm --prefix functions run stripe:verify-live -- --project phoenix-cleanhouse
```

The check is read-only. It takes the latest `STRIPE_SECRET_KEY` from Secret Manager into memory, checks
that the key's account is `acct_1GfryQKsstp3aqoP`, and retrieves every `STRIPE_PRICE_*` in the env file.

**Expected result:** `account acct_1GfryQKsstp3aqoP OK`, and 12 prices OK, live and active.

#### C2b. Mark the App Review demo account (S5, before C3 and C4)

The functions and both rulesets identify the shared demo account (`demo_user@appdemo.net`, whose
password is in the app) by a server-set `demo: true` claim only. Until it is set, the demo login is
unrestricted on the server, so the functions and rules deploys refuse to run without it
(`scripts/preflight-demo-account.js`, a predeploy hook).

```bash
npm --prefix functions run demo:mark-account                       # dry run
npm --prefix functions run demo:mark-account -- --uid <UID> --apply
```

The dry run finds the account by its email and prints its uid. **Check that uid against the App Review
account** (Firebase console, Authentication) before `--apply`: if someone changed the demo email and
another account took it, the email finds the wrong account. Then apply with `--uid`.

**Expected result:** `{"outcome":"marked","uid":"<UID>",...}`. Re-run it (idempotent) after C3: until
the new functions are live, a role change on the account made by the old functions drops the claim.
Also confirm the account's password is `DemoUser1`, the one the app uses: the scheduled
`restoreDemoAccount` puts that password back whenever it changes. The mark records no password
baseline, so the first restore after C3 (and after each re-run) resets the password to `DemoUser1`
and signs App Review out once. Once marked, a re-run without `--uid` refuses if the demo email now
belongs to a different account than the one recorded.

#### C3. Functions

First compare `firebase functions:list --project phoenix-cleanhouse` with `ALL_FUNCTIONS` in
`scripts/deploy-batched.sh`. If the deploy offers to delete a function no longer exported, decide
beforehand.

```bash
npm --prefix functions run build
firebase deploy --only functions --project phoenix-cleanhouse
```

**Expected result:** the predeploy prints `[preflight-demo-account] ✓ demo account <UID> carries the
demo claim` (if it says `Deploy blocked`, run C2b), and every function deploys, including the new ones
(`getDocumentLink`, `resolveFailedPaymentOffline` and `restoreDemoAccount`). Then:

```bash
gcloud functions describe createOperatorSubscription --region us-central1 --project phoenix-cleanhouse --format='value(serviceConfig.secretEnvironmentVariables)'
```

shows `STRIPE_SECRET_KEY` at version **7**, and the same command for `connectStripeAccount` with
`--format='value(serviceConfig.environmentVariables.CONNECT_BASE_URL)'` prints
`https://regroup-app.com/connect`.

#### C4. Rules

```bash
cd mobile
npm run deploy:rules:dry
npm run deploy:rules
cd ..
```

This deploys #289's rules (guest Stripe billing ids become server-only) and #287's (residents can no
longer set `autoPayEnabled`), along with everything else on `main`.

**Expected result:** the demo-account preflight passes (C2b), both the Firestore and Storage rulesets
release, and the dry run compiles cleanly.

#### C4b. Clear the stored auto-pay flags (M7, #287)

Run this after C4, so residents can't set the flag again. #287 removes the switch, but guests who turned
it on still have `autoPayEnabled: true`. `scheduledRentCollection` selects guests on
`autoPayEnabled == true` and `rentOwed > 0` (`functions/src/scheduled/scheduledRentCollection.ts`), so
it keeps picking them up.

1. Firestore console → `guests` → filter `autoPayEnabled == true`. Count the matches.
2. If there are a handful, set each one's `autoPayEnabled` to `false` in the console. If there are more,
   there's no backfill script yet: write one in `functions/src/scripts/` on the pattern of the other
   `backfill*` scripts, and rehearse it on the emulator first (`scriptBootstrap.ts`).

**Expected result:** the `autoPayEnabled == true` filter on `guests` returns nothing.

#### C5. Indexes

```bash
cd mobile && npm run deploy:indexes && cd ..
```

**Expected result:** `firebase firestore:indexes --project phoenix-cleanhouse` includes the two
`drug-tests` and two `chat` indexes. Index builds can take minutes.

#### C5a. Backfill the house search listings (after C3, C4 and C5)

Signed-out house search reads the `house-listings` docs the backfill writes, so it is empty until this runs.

```bash
cd functions
npm run backfill:house-listings:dry-run
npm run backfill:house-listings:apply
cd ..
```

**Expected result:** the dry run lists the houses it would write, and `apply` writes the same set. Run it
once; it can't be undone except from a backup (A6).

The #145 `migrate:house-roles` and #141 `backfill:dispute-identity` steps in `regroup/CLAUDE.md` "Deploy
order" are skipped on purpose: both merged before the 2026-11-11 deploy, new houses don't need them
(`createHouses` writes the owner record), and the existing houses are test data (owner, 2026-11-27). If the
owner reverses that, run them from that section before opening sales.

#### C5b. TTL policies on the server-only expiring docs (after C3)

Two server-only collections carry an `expireAt` Timestamp that nothing deletes until a TTL policy
does: `rateLimits` (the meeting-search and contact-form counters, a day after their window) and
`connectRefreshTokens` (S12's single-use Stripe Connect refresh tokens, an hour after issue). The
code already refuses an expired token, so this is storage cleanup, not security. One-time, per
project:

```sh
gcloud firestore fields ttls update expireAt --collection-group=rateLimits --enable-ttl --project phoenix-cleanhouse
gcloud firestore fields ttls update expireAt --collection-group=connectRefreshTokens --enable-ttl --project phoenix-cleanhouse
```

**Expected result:** `gcloud firestore fields ttls list --project phoenix-cleanhouse` shows both
`expireAt` policies, `CREATING` at first, then `ACTIVE`. Firestore deletes an expired doc within
about 24 hours of its `expireAt`, not at once.

#### C6. Web hosting (the `/connect` rewrites)

```bash
cd web
npm ci
npm run build
npm run deploy
cd ..
```

**Expected result:** `curl -s https://regroup-app.com/connect/stripe-return | head -c 300` no longer shows
the Angular page (`<app-root>`); it shows the function's response.

#### C7. Let the functions account sign document links

```bash
P=phoenix-cleanhouse
N=$(gcloud projects describe $P --format='value(projectNumber)')
SA="$N-compute@developer.gserviceaccount.com"
gcloud services enable iamcredentials.googleapis.com --project $P
gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --member="serviceAccount:$SA" --role=roles/iam.serviceAccountTokenCreator --project $P
```

**Expected result:** `gcloud iam service-accounts get-iam-policy "$SA" --project $P` lists
`roles/iam.serviceAccountTokenCreator` for the account itself.

#### C7b. Cancel the legacy subscriptions (M7)

Live Stripe still has 7 active subscriptions on the legacy `plan_HFkfwM5lQx6oud` ($10/mo house) and
`plan_HFkh7QvRnNjMy8` ($1/mo resident) prices. The owner confirmed (2026-11-27) that all of them are
outdated, inactive or test accounts. One still bills $11 a month to a real card. Run this after C3,
because the new webhook code is what handles the cancellations. A canceled subscription can't be
reactivated. The one that bills is refunded in C7c, after this step (owner, 2026-11-29).

Create a restricted live key on `acct_1GfryQKsstp3aqoP` (Developers → API keys → **Create restricted
key**) with **Subscriptions: Write**, which includes read. Revoke it when you're done. Then, from
`regroup/functions`:

```bash
read -rs "STRIPE_SECRET_KEY?Restricted key: "; echo; export STRIPE_SECRET_KEY
npm run legacy:cancel        # dry run: lists the legacy subscriptions and everything it won't touch
npm run legacy:cancel -- --apply --ids=<the 7 ids> --record=$HOME/.config/regroup-launch/legacy-cancel.json
unset STRIPE_SECRET_KEY
```

Before it lists anything, the script reads the key's own account (`GET /v1/account`). It refuses
unless that account is `acct_1GfryQKsstp3aqoP`, and it refuses if the lookup fails (S10). The dry run
makes the same check, so a key that can't read its account fails there, before anything is canceled. If
it fails with a permissions error, give the restricted key read access to the account as well, and run
the dry run again. Use only the IDs the dry run listed: `--apply` refuses any other ID, and a record
path inside the repository. The record file (mode 600, never overwritten) is written before any Stripe
write. Each subscription is marked `regroup_launch_cancel: "true"` before it is canceled, so the
operator gets no "canceled" push.

**Expected result:** the dry run prints `Stripe mode: live, account acct_1GfryQKsstp3aqoP` and the 7
legacy IDs. `--apply` prints `Canceled (7): …`, and the record file lists the same 7. Then
`stripe get /v1/subscriptions --live -d price=plan_HFkfwM5lQx6oud` and the same with
`-d price=plan_HFkh7QvRnNjMy8` each return an empty list (the list leaves out canceled subscriptions).

#### C7c. Refund the legacy subscription that billed (M7)

Owner decision (2026-11-29): refund **every** invoice of the one legacy subscription that bills $11 a month
(`plan_HFkfwM5lQx6oud` $10 house + `plan_HFkh7QvRnNjMy8` $1 resident), once C7b has canceled it. Run it
after C7b, so nothing new is billed between counting and refunding, and so after C3: until C3 the deployed
functions hold the Homegroups key (Context), so each refund's `charge.refunded` event fails its charge
lookup, answers 500 and is retried by Stripe for three days, with an error in the logs each time. Nothing
else changes on either code.

**What the webhook does with these refunds** (checked in code, `stripeWebhook.ts` `handleChargeRefunded`,
`transferReversals.ts`, `refundRestore.ts`): it merges `refundedAmountCents` into `payments/{payment
intent}`, a record with no house and no resident (`payment_intent.succeeded` writes one with `houseId` and
`guestId` null for an intent without rent metadata; if that event never arrived, the refund creates one with
no `createdAt` or house, which no app query matches). The charge has no transfer, so no house transfer is
reversed, and the payment never lowered rent, so no balance is put back. No push and no email.
`charge.refund.updated` only re-checks the (missing) transfer. Stripe itself emails the customer a refund
receipt if Settings → Customer emails → **Refunds** is on: decide that before you start.

1. **Find the subscription and its customer.** For each subscription C7b canceled, count its paid invoices:

   ```bash
   REC=$HOME/.config/regroup-launch/legacy-cancel.json
   for id in $(jq -r '.[].id' "$REC"); do
     stripe get /v1/invoices --live -d subscription="$id" -d status=paid -d limit=100 |
       jq -r --arg id "$id" '[.data[] | select(.amount_paid > 0)] as $p
         | "\($id) paid=\($p | length) total_cents=\([$p[].amount_paid] | add // 0) has_more=\(.has_more)"'
   done
   ```

   Exactly one should show `paid` above 0. If more than one does, stop: the owner decided for one. If
   `has_more=true`, there are more than 100 invoices: page with `-d starting_after=<last invoice id>`.
   Its customer: `jq -r --arg s "<sub id>" '.[] | select(.id == $s) | .customer' "$REC"`.

2. **List its paid invoices, then write down the count and the total:**

   ```bash
   stripe get /v1/invoices --live -d subscription=<sub id> -d status=paid -d limit=100 |
     jq -r '.data[] | select(.amount_paid > 0)
       | [.id, .number, .amount_paid, .currency, (.status_transitions.paid_at // 0 | todate)] | @tsv'
   stripe get /v1/charges --live -d customer=<cus id> -d limit=100 |
     jq -r '.data[] | select(.amount_refunded > 0) | [.id, .amount, .amount_refunded] | @tsv'
   ```

   Sum `amount_paid`, don't multiply the count by $11: early invoices can differ (prorations, quantity
   changes). `amount_paid` isn't net of refunds: the second command lists any payment already refunded,
   in part or in full; leave those out (or refund only the rest) and say so in the record. **Stop here
   until the owner has seen the count and the total and said to go ahead.** Refunds are paid from
   Regroup's Stripe balance (Dashboard → Balances); if it can't cover the total, Stripe debits the bank
   account or holds the refund as pending.

3. **Start the record** before the first refund, next to C7b's, mode 600 and outside the repository.
   Replace every `<…>` first (count and total as plain numbers); a placeholder left in fails the command:

   ```bash
   umask 077; set -o noclobber
   jq -n --arg sub "<sub id>" --arg cus "<cus id>" --arg approved "<date>" \
     --argjson count <count> --argjson total <total cents> \
     '{subscription: $sub, customer: $cus, ownerApproved: $approved,
       invoiceCount: $count, totalCents: $total, refunds: []}' \
     > "$HOME/.config/regroup-launch/legacy-refunds.json"
   ```

4. **Refund each payment by hand** in the Dashboard (live mode): Customers → the customer → Payments. For
   each succeeded payment of one of the listed invoices, open the payment and choose **Refund**: the full
   amount, reason "Requested by customer", then confirm. Refund from the payment, not with the invoice's
   "Issue credit note", which can credit the customer's Stripe balance instead of the card. After each
   one, add `{ "invoice": "in_…", "payment": "pi_…", "amountCents": …, "refund": "re_…", "status": "…" }` to
   `refunds` in the record (the refund's id and status show on the payment's page once it is made).

**Expected result:** the record lists as many refunds as step 2 counted, and their amounts add up to its
total. Each refund is `succeeded` or `pending`. A refund on an old charge can fail later (expired or closed
card): Stripe marks it `failed` and returns the money to the balance. Write those down and tell the owner,
who decides how to repay them. Then C8 also checks the `charge.refunded` events, and once C9 is set up
its query shows no error from `stripeevents` for them.

#### C8. The webhook secret check

Now run A4 step 2. C7b's cancellations sent real `customer.subscription.deleted` events:
`stripe get /v1/events --live -d type=customer.subscription.deleted -d limit=10` must show
`pending_webhooks: 0` for them.
C7c's refunds sent `charge.refunded` events: `stripe get /v1/events --live -d type=charge.refunded -d limit=100`
must show `pending_webhooks: 0` for them too.

#### C9. Alerts on the money paths (M10, the ops half)

Production has one alert policy (account deletion). Nothing tells you when rent charging, rent
collection or a Stripe webhook fails. The app side (render crashes to Sentry) is #287.

1. Console → Monitoring → Alerting → **Edit notification channels** (project `phoenix-cleanhouse`): add
   an Email channel to an inbox you read. Skip this if the account-deletion policy's channel already is one.
2. Console → Logging → **Logs Explorer**, project `phoenix-cleanhouse`. Paste this query. Gen2 functions
   log under Cloud Run, with the service name in lowercase:

   ```
   resource.type="cloud_run_revision"
   resource.labels.service_name=("rentcharges" OR "scheduledrentcollection" OR "stripeevents" OR "handlestripeconnectwebhook" OR "weeklytransfers" OR "createoperatorsubscription")
   severity>=ERROR
   ```

   **Run query.** On a quiet day it should return nothing, or only errors you already know about.
   `createoperatorsubscription` is there for #290: when checkout's records can't be written, it cancels
   the new Stripe subscription and logs an error. If that cancel also fails it logs "Checkout subscription
   left live with no records: cancel it by hand", with the subscription and customer ids. Cancel that
   subscription in the Dashboard the same day.

3. **Actions → Create log alert.** Name it `regroup money-path errors`. Keep the query. Set
   "Time between notifications" to 5 minutes and "Incident autoclose" to 1 day, then pick the C9.1
   channel and **Save**.
4. Add a second alert for a job that stops running, which errors alone don't show. Monitoring →
   Alerting → **Create policy** → metric **Cloud Scheduler Job → Job attempts** (`scheduler.googleapis.com/job/attempt_count`). Filter
   `job_id` to the `rentCharges` job (`firebase-schedule-rentCharges-us-central1`) and set
   **Metric absence** to 3 hours, since it runs hourly at :05. Use the same channel and **Save**.

**Expected result:** Monitoring → Alerting lists three policies. To check the first one, Logs Explorer →
the query → **Create log alert** → **Preview** shows matches over the last 7 days. If it shows none,
widen the window rather than writing a test error to production.

**If it fails:** if the query returns nothing at all over 30 days, even without `severity`, check the
service names with
`gcloud run services list --project phoenix-cleanhouse --region us-central1 --format="value(metadata.name)"`.

#### C10. Sentry for the website and the functions (S11)

The mobile app already reports to Sentry; the website (browser and `ssr`) and the Cloud Functions
have the code but stay silent until they have a DSN. Follow "Owner steps (S11)" in
[`environment-and-secrets.md`](../environment-and-secrets.md#owner-steps-s11): create the
`regroup-web` and `regroup-server` projects, turn on the data scrubber and IP-address storage
prevention (in the existing mobile project too: its JS events are scrubbed in the app since S15,
but native crash reports are not), commit the DSNs, then redeploy the functions and the website.
The mobile app needs no DSN change. For readable mobile
crash reports, set up the source-map upload on the archiving machine ("Mobile source maps and
debug symbols", same page) before the store build; `npm run check:env:release` checks it.

**Expected result:** Console → Functions → any function → Environment variables lists `SENTRY_DSN`;
the archive log has no `Sentry: source map upload skipped` line; in Sentry, the **mobile** project
(DSN id `4306202`) → Settings → Security & Privacy shows Data Scrubber, Use Default Scrubbers and
Prevent Storing of IP Addresses all on. Do that last check before the store build even if the
website and functions wait: it is the only scrubber native crash reports pass through.

### Part D — Open sales (B4)

After C3, checkout refuses unless `config/sales.open` is true. Open it only when you're ready to take
customers.

```bash
cd functions
npm run switch:set -- --switch=sales --value=true          # prints current and intended, writes nothing
npm run switch:set -- --switch=sales --value=true --apply  # check the project it names first
```

**Expected result:** the second command reports `config/sales.open: true` on `phoenix-cleanhouse`. To
close sales again, run the same with `--value=false`.

### Part E — Store builds (B7)

1. **Device pass** on physical iOS and Android devices, from `main`. Use
   `regroup/docs/operations/manual-tasks/2026-11-11-rn-0.88-device-runbook.md`, and record the DEVS rows in
   `regroup/mobile/docs/e2e/coverage-matrix.md`.
2. **iOS:** Xcode → `regroup/mobile/ios/rats.xcworkspace`, scheme `rats`, Release → Product → Archive →
   Distribute → App Store Connect. The repo is at 1.54 (41), bumped for this upload: check that App Store
   Connect doesn't already hold that version or build, and bump again before any later upload.
3. **Android:** sign with the upload key and run `cd regroup/mobile/android && ./gradlew bundleRelease`.
   Upload `app/build/outputs/bundle/release/app-release.aab` to the internal track, then production.
   The repo is at 0.56 (40), bumped for this upload: check that Play Console doesn't already hold
   versionCode 40 or higher.
4. **Review notes:** the demo operator account and what a reviewer should try.

No notice goes to existing operators: the owner confirmed (2026-11-27) that every legacy subscriber is
an outdated, inactive or test account (C7b).

### Part F — Minimum app version (spec §5 step 10.6)

Only once the new version is downloadable in that store: set earlier, it blocks everyone on that
platform from an app they can't get yet. Each platform has its own value (the repo is at iOS `1.54`
and Android `0.56`; use the version you just released).

```bash
cd functions
npm run switch:set -- --switch=minVersion --platform=ios --value=<new iOS version>            # dry run
npm run switch:set -- --switch=minVersion --platform=ios --value=<new iOS version> --apply
npm run switch:set -- --switch=minVersion --platform=android --value=<new Android version> --apply
```

**Expected result:** within a minute, an older build shows "Update required" with a store button, and
the new build opens normally. To undo it, run the same with `--value=none` (or a lower version):
blocked users get straight back in on their next launch or return to the app.

## Verification

After C1–C8 (with C7b and C7c) and D:

- **A test signup on the web** (`https://regroup-app.com/signup`) with a real card reaches the trial. In
  Stripe, a customer and a `trialing` subscription on a tier price appear on **regroup-app.com**.
- **On the phone, the operator connects a bank account:** Stripe onboarding opens and returns to the
  app, and Payments shows the new status without leaving the screen (#294). Then
  `stripe accounts list --live --limit 3` shows the new connected account.
- **An invite email opens the app's invite screen** on iOS and Android.
- **Phone sign-in is off** (A5), and no guest has `autoPayEnabled: true` (C4b).
- **Backups and TTL are on:** delete protection and the daily schedule (A6), and both TTL policies `ACTIVE` (C5b).
- **Signed-out house search returns houses** (C5a).
- **Every secret exists and SendGrid sends:** an invitation email arrives in a real inbox (C0).
- **A resident pays rent,** and the payment shows on Regroup's account with a transfer to the house's
  connected account.
- **Refund that test payment** (Dashboard → Payments → Refund), then cancel the test subscription.

## Rollback

- **Functions:** redeploy the previous commit's build (`git switch --detach <previous main>`, then C3). The
  old code has no sales switch, so close sales first (D, with `false`) only if you're on the new code.
- **Rules:** `firebase deploy --only firestore:rules,storage --project phoenix-cleanhouse` from the
  previous commit's `regroup/mobile/firebase`.
- **Hosting:** Firebase console → Hosting → Release history → roll back.
- **Stripe:** reactivate an archived price with `stripe prices update <id> --live --active=true`, and
  archive a created one with `--active=false`.
- **Secret:** `gcloud secrets versions disable 7 --secret=STRIPE_SECRET_KEY --project=phoenix-cleanhouse`.
  Then `latest` is the Homegroups key again, which is wrong, so redeploy only after adding a correct
  version.

## Notes & Gotchas

- **When the operator portal ships,** delete "(coming soon)" from the compliance export and analytics
  bullets in `regroup/web/src/app/components/pricing/pricing-one/pricing-one.component.html` (#295).

- **Never `gcloud secrets versions add` with `read -p` in zsh.** It stores an empty value; that is what
  created the empty versions 4–6. Use `read -rs "var?prompt"` as above.
- **`npm run deploy:batched` is for deploy quotas only.** Before #285 it deploys production with
  whatever `lib/` holds, with no `--project` and no build. From #285 it needs
  `-- --project <id>` and builds first. Run `env:write` before it, as for C3.
- **Staging (`regroup-e2e`) already matches `main`** (2026-11-22). Rehearse C3–C6 there first with
  `--project regroup-e2e`. `env:write` refuses `regroup-e2e` (only production has a committed source), so
  keep staging's own `functions/.env.regroup-e2e` with its sandbox price IDs; the preflight refuses the
  deploy without it.
