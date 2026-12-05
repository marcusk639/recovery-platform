---
name: regroup-stripe-scenarios
description: "Drive real Stripe test-mode refunds and disputes through Regroup's webhook handlers on the local emulators and check the money moved as designed. Usage: /regroup-stripe-scenarios refund|dispute|dispute-won|replay <evt_id>"
disable-model-invocation: true
---

> **Unit:** `regroup/` (paths below are from the repo root unless they say otherwise).
> Background: layer 2 of `regroup/docs/operations/stripe-testing.md` and
> `regroup/scripts/stripe-scenario.js`.

This runs against the fully emulated `demo-regroup-e2e` suite from `scripts/test-prep.sh`,
not the doc's `firebase emulators:start --only functions --project phoenix-cleanhouse`.
With only the functions emulator up, the handlers' Firestore writes (the
`webhookEvents` claims, at least) would go to the real phoenix-cleanhouse project.
A `demo-` project can't reach any real resource.

## Arguments

- `refund`: a $500 destination charge to the test house, then a full refund.
- `dispute`: the same charge with Stripe's dispute card.
- `dispute-won`: as `dispute`, then Stripe's winning evidence (closes as won in minutes).
- `replay <evt_id>`: redeliver an event to test idempotency.

## Preconditions (check each; stop and ask if one is missing)

- Stripe CLI logged in (`stripe config --list` shows an account), to the **same** account
  as the key below.
- `regroup/functions/.secret.local` (gitignored) holds an `sk_test_`/`rk_test_`
  `STRIPE_SECRET_KEY` and `STRIPE_TEST_HOUSE_ACCOUNT=acct_…`, a test connected account
  with transfers active. Check the prefixes and say whether they're present; never
  print the values. `stripe-scenario.js` refuses a live key on its own.
- `monorepo-run-check` passes: no other product's emulators running.

## Steps

1. **Listen secret**, from `regroup/functions`: `npm run stripe:listen:secret`. It writes
   `STRIPE_TEST_WEBHOOK_SECRET` and `STRIPE_CONNECT_TEST_WEBHOOK_SECRET` into
   `.secret.local`. The emulator reads secrets at start, so do this before step 2, or
   restart the emulators afterwards. Never put the listen secret in
   `STRIPE_WEBHOOK_SECRET` (the live one): every event would then fail with a 400.
2. **Emulators**, from the repo root, in the background: `./scripts/test-prep.sh`.
3. **Forward events**, in the background. Don't use `npm run stripe:listen` here: it
   targets the phoenix-cleanhouse URL.
   ```bash
   stripe listen \
     --forward-to http://127.0.0.1:5001/demo-regroup-e2e/us-central1/stripeEvents \
     --forward-connect-to http://127.0.0.1:5001/demo-regroup-e2e/us-central1/handleStripeConnectWebhook
   ```
4. **Scenario**, from `regroup/functions`: `npm run stripe:scenario:<refund|dispute|dispute-won>`.
   It prints the PaymentIntent id and what to expect.
5. **Check the outcome.** All three must hold:
   - The `stripe listen` output shows `[200]` for `charge.refunded` / `charge.dispute.created`
     (or `charge.dispute.closed`) on the right endpoint. Any 4xx/5xx: look it up in
     stripe-testing.md's response table.
   - The event's claim is `done`:
     `curl -s "http://127.0.0.1:8080/v1/projects/demo-regroup-e2e/databases/(default)/documents/webhookEvents/<evt_id>"`.
   - The money: the charge's transfer has a reversal of exactly **48500** cents ($485.00)
     for refund and dispute, carrying the refund or dispute id in its metadata, and for
     `dispute-won` a 48500 transfer back to the house. Read it with the Stripe MCP read
     tools (`stripe_api_read`) or `stripe get /v1/transfers/<tr_id>/reversals`. The test
     charge has no `platformMarginCents`, so the fallback net-share rule applies
     ($500 − $15 fee); the app's real fee differs (see "Expected fee split").
6. **`replay <evt_id>`**: `stripe events resend <evt_id>`. Expect `[200]`, the claim still
   `done`, and **no second reversal**. A second reversal is a CRITICAL money bug: stop and
   report it with both reversal ids.

## Report

Per scenario: the PaymentIntent, event ids, HTTP statuses, claim states and the reversal
or transfer amounts against the expected 48500, then pass or fail. Stop the background
`stripe listen` and the emulators (Ctrl-C equivalent: kill the processes you started)
unless the user wants them kept.

For a code review of what the run exercised, use the `regroup-stripe-webhook-reviewer` agent.
