# Stripe webhook setup (Homegroups)

How to register Homegroups' Stripe webhook endpoints, which events each one needs, and how to confirm the handlers act on them. Source of truth for the event list is `processEvent` in `functions/src/http/stripeWebhook.ts`. If you add a `case` there, add the event here and in Stripe.

Nothing in the repo configures the Stripe side. An event that is not enabled on the endpoint is never delivered, so the handler never runs and nothing fails visibly.

## 1. The two endpoints

Both are exported from `functions/src/http/stripeWebhook.ts` (region `us-central1`) and share one `processEvent`.

| Function               | URL path               | Stripe listener type            | Signing secret (Secret Manager)  |
| ---------------------- | ---------------------- | ------------------------------- | -------------------------------- |
| `stripeWebhook`        | `/stripeWebhook`       | Events on **your account**      | `STRIPE_WEBHOOK_SECRET`          |
| `stripeConnectWebhook` | `/stripeConnectWebhook`| Events on **Connected accounts**| `STRIPE_CONNECT_WEBHOOK_SECRET`  |

Production URL: `https://us-central1-recovery-connect-cad4b.cloudfunctions.net/<function>` (confirm with `firebase functions:list --project recovery-connect-cad4b`).

Facts that decide where an event must be enabled:

- Donations are **destination charges on the platform account**. Their PaymentIntents, charges, refunds and disputes all belong to the platform account, so every event below goes on the **platform** endpoint (`stripeWebhook`).
- Events from a connected account carry a top-level `account` id. The handlers deliberately ignore those for money: no donation credit, refund or dispute is booked from them (`donationIncome.ts`, `donationReversals.ts`, `donationDisputes.ts`). Do not enable the refund and dispute events on the Connect endpoint expecting them to book anything.
- Test and live are separate in Stripe: each mode has its own endpoints and its own `whsec_` secrets. The code picks the mode from the key in use (`STRIPE_TEST_SECRET_KEY` set means test) and acknowledges, without using, events from the other mode (`stripeLivemode` check).
- **Production is live only.** `recovery-connect-cad4b` binds only the names in `functions/src/utils/runtimeSecrets.ts`, and `runtimeSecrets.test.ts` fails if a `STRIPE_TEST_*` name is added: binding `STRIPE_TEST_SECRET_KEY` would switch production to test mode. So a test-mode endpoint pointed at the production URL always gets `400 invalid signature`. Never set `STRIPE_TEST_*` secrets on `recovery-connect-cad4b` to fix that. Run test-mode checks in the emulator (section 5D), or in a non-production project whose `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` hold test values (an `sk_test_` key selects test mode). `homegroups-e2e` currently has placeholder secrets, so it needs real test values first.

## 2. Events to enable on the platform endpoint (`stripeWebhook`)

| Event                                    | Handler                                      | Effect                                                                                              | Added by |
| ---------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------- |
| `checkout.session.completed`             | `handleCheckoutSessionCompleted`             | Activates a group or intergroup subscription                                                        | existing |
| `invoice.payment_succeeded`              | `handleInvoicePaymentSucceeded`              | Subscription renewal status                                                                         | existing |
| `invoice.payment_failed`                 | `handleInvoicePaymentFailed`                 | Marks the subscription past due                                                                     | existing |
| `customer.subscription.updated`          | `handleSubscriptionUpdated` (+ intergroup)   | Syncs subscription status                                                                           | existing |
| `customer.subscription.deleted`          | `handleSubscriptionDeleted` (+ intergroup)   | Marks the subscription canceled                                                                     | existing |
| `customer.subscription.trial_will_end`   | `handleTrialWillEnd`                         | Trial reminder                                                                                      | existing |
| `payment_intent.succeeded`               | `handlePaymentIntentSucceeded`               | Credits a card donation to the treasury, re-applies any refund or dispute already booked            | existing |
| `payment_intent.payment_failed`          | `handlePaymentIntentFailed`                  | Marks the donation failed                                                                           | existing |
| `charge.dispute.created`                 | `handleDisputeCreated`                       | Records `stripe_disputes/{id}`, emails super admins once, debits the treasury only if later lost    | existing (verify it is on) |
| **`charge.refunded`**                    | `handleChargeRefunded` -> `syncChargeReversals` | Books the refunded total as `transactions/stripe_refund_<pi>`                                    | this PR |
| **`refund.updated`**                     | same                                         | A refund's status changed (for example it was canceled): the booked total is corrected              | this PR |
| **`refund.failed`**                      | same                                         | A refund failed: the money is put back on the books                                                 | this PR |
| **`charge.dispute.closed`**              | `handleDisputeClosed`                        | Lost: books `transactions/stripe_dispute_<pi>`. Won: nothing is debited                             | this PR |

Optional, log-only (safe to leave off): `invoice.upcoming`, `charge.succeeded`, `charge.failed`. Any event not in the table is logged as "Unhandled event type" and acknowledged, so enabling extra events is harmless but noisy.

**Without the four bold events, refunds and lost disputes never reach the treasury.** The books then overstate what the group holds.

## 3. Add the events (Dashboard), start to finish

For production, do this in **live mode** (the mode toggle is at the top of the Dashboard). To rehearse in test mode first, point a test-mode endpoint at a non-production project or use `stripe listen` (section 5D), never at the production URL (section 1).

1. Open Stripe Dashboard -> **Developers** -> **Webhooks**.
2. Find the destination whose URL ends in `/stripeWebhook` (not `/stripeConnectWebhook`). If none exists, create one: **Add endpoint**, paste the function URL, choose **Events on your account**, then continue with step 4. Copy its signing secret (step 6).
3. Open it and choose **Update details** (or the pencil next to "Listening to").
4. Under **Select events**, tick the events in section 2 that are not yet ticked. For this change that is at least `charge.refunded`, `refund.updated`, `refund.failed`, `charge.dispute.closed`, and confirm `charge.dispute.created`.
5. **Save**. Editing the event list does not change the signing secret, so no redeploy is needed.
6. Only when you created a new endpoint: reveal its **Signing secret** (`whsec_...`) and store it:
   ```bash
   # live endpoint only: production binds no STRIPE_TEST_* secret (section 1)
   firebase functions:secrets:set STRIPE_WEBHOOK_SECRET --project recovery-connect-cad4b
   firebase deploy --only functions:stripeWebhook,functions:stripeConnectWebhook --project recovery-connect-cad4b
   ```
   Never commit a `whsec_` value. A wrong or missing secret makes every delivery fail with `400 invalid signature` (or `500` when the secret is unset).
7. Confirm the endpoint's status is **Enabled** and that it is the only enabled destination pointing at this function. A duplicate destination delivers each event twice (the idempotency lock absorbs it, but it doubles load).

### Same change from the CLI

`enabled_events` **replaces** the whole list. Pass every event from section 2, not just the new ones.

```bash
stripe webhook_endpoints list --live            # find we_... for /stripeWebhook (omit --live for test)
stripe webhook_endpoints update we_XXXX \
  -d "enabled_events[]=checkout.session.completed" \
  -d "enabled_events[]=invoice.payment_succeeded" \
  -d "enabled_events[]=invoice.payment_failed" \
  -d "enabled_events[]=customer.subscription.updated" \
  -d "enabled_events[]=customer.subscription.deleted" \
  -d "enabled_events[]=customer.subscription.trial_will_end" \
  -d "enabled_events[]=payment_intent.succeeded" \
  -d "enabled_events[]=payment_intent.payment_failed" \
  -d "enabled_events[]=charge.dispute.created" \
  -d "enabled_events[]=charge.dispute.closed" \
  -d "enabled_events[]=charge.refunded" \
  -d "enabled_events[]=refund.updated" \
  -d "enabled_events[]=refund.failed"
```

## 4. Other prerequisites for the new behavior

- **Dispute alert email** needs `SENDGRID_API_KEY` (already bound in `src/index.ts`) and at least one `users` document with `role == "superAdmin"` and an `email`. Create one with the `setUserAsSuperAdmin` callable. With none, the handler logs `DISPUTE ALERT NOT SENT` and sets `alertFailedAt` on `stripe_disputes/{id}`. The event still succeeds.
- **Firestore rules** from this PR (a refunded or failed donation cannot be set back to completed) need `firebase deploy --only firestore:rules --project recovery-connect-cad4b`.
- **Deploy functions** (`npm run deploy:changed` in `functions/`) so the new cases exist before the events are enabled. Enabling first just logs "Unhandled event type" and acknowledges, which loses those refunds for good (Stripe does not retry an event the endpoint acknowledged; resend it from the Dashboard).
- **Decision still open:** a refund or lost dispute is taken from the platform balance unless the transfer is reversed. See the PR description.

Order: deploy functions and rules, then enable the events, then verify.

## 5. Verify it works

### A. Delivery and signature

Dashboard -> Webhooks -> the endpoint -> **Event deliveries**. Each event should show `200`. `400` means a bad signing secret; `409` means the event is being processed (Stripe retries, normal); `500` means the handler failed and Stripe will retry (read the function logs).

B and C use test cards, so run them in the emulator (D) or a non-production project with test keys, not on `recovery-connect-cad4b`. On production, check A once the events are enabled.

### B. Refund, test mode

1. Make a test card donation to a group (card `4242 4242 4242 4242`). Note the treasury balance and the PaymentIntent id `pi_...`.
2. Dashboard -> Payments -> that payment -> **Refund**, partial first, then the remainder.
3. After each refund check:
   - `transactions/stripe_refund_<pi>` exists, type `expense`, in dollars, equal to the refunded total so far.
   - `groups/{groupId}/donations/{id}` has `amountRefunded`; `status` becomes `refunded` only when fully refunded.
   - The group's treasury balance dropped by the same amount.
   - `processed_stripe_events/{evt_id}` has `status: "processed"`.

### C. Dispute, test mode

1. Donate with card `4000 0000 0000 0259` (opens a dispute after the charge).
2. Check `stripe_disputes/{dp_id}`, and that each super admin received **one** email (amount, reason, evidence due date, dashboard link, group name, no donor).
3. In the Dashboard, close the dispute as lost (see Stripe's "Testing disputes" docs for the evidence values that force a win or a loss). Then `transactions/stripe_dispute_<pi>` appears and the treasury drops. If won (`winning_evidence`), nothing is debited.

### D. Local development

```bash
stripe listen --forward-to http://localhost:5001/recovery-connect-cad4b/us-central1/stripeWebhook \
  --events payment_intent.succeeded,charge.refunded,refund.updated,refund.failed,charge.dispute.created,charge.dispute.closed
```

`stripe listen` prints a `whsec_...`: put it in `functions/.secret.local` as `STRIPE_WEBHOOK_SECRET`, with an `sk_test_` key as `STRIPE_SECRET_KEY` (never commit either). Use the bound names: the functions declare only the names in `runtimeSecrets.ts`. `stripe trigger` fixtures are not tied to a Homegroups donation, so they only prove delivery and signature; use B and C for the real flow. Run only one product's emulators at a time.

## 6. What the handlers return, and why it matters

| Result                                         | HTTP | Stripe does                                  |
| ---------------------------------------------- | ---- | -------------------------------------------- |
| Processed, duplicate, other-mode, unhandled    | 200  | Stops retrying                               |
| Another delivery of the same event is running  | 409  | Retries later                                |
| Handler threw (for example a reversal that arrived before the donation's credit; waits up to 1 day after payment) | 500 | Retries with backoff (live mode: up to 3 days) |
| `NonRetriableError`                            | 200  | Stops retrying; the error is logged          |
| Bad signature or unset secret                  | 400 / 500 | Retries fail the same way until the secret is fixed |

Stripe **disables an endpoint that keeps failing**, and this endpoint also carries subscription events. That is why the dispute alert never fails the event. When you see sustained 500s, fix them promptly and check the endpoint is still enabled.

## 7. Troubleshooting

| Symptom                                           | Check                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Refund happened, treasury unchanged               | Is `charge.refunded` enabled on the **platform** endpoint, in the right mode? Is the delivery `200`? Log "Unhandled event type" means functions were not deployed. |
| Log "Ignoring an event from the other mode"      | Test event reached a live key (or the reverse). Check the secret and key pair for that mode. |
| Log "Refund event from a connected account ignored" | The event came through, or from, a connected account. Donations are platform charges; check the destination type. |
| `400 invalid signature`                           | Wrong `whsec_` for that endpoint; re-set `STRIPE_WEBHOOK_SECRET` (or `STRIPE_CONNECT_WEBHOOK_SECRET`) and redeploy. A test-mode endpoint aimed at production always gets `400` (section 1): don't bind `STRIPE_TEST_*` secrets there. |
| No dispute email                                  | Logs for `DISPUTE ALERT NOT SENT`; `alertFailedAt` on `stripe_disputes/{id}`; a superAdmin user with an email; `SENDGRID_API_KEY`. |
| An event was missed while it was disabled         | Dashboard -> the event -> **Resend** to the endpoint. Handlers are safe to re-run; each sync re-reads Stripe's current state. |

Related: `docs/technical/architecture.md` section 7 (HTTP endpoints), `functions/src/utils/stripeEventLock.ts` (idempotency), `.claude/rules/` for Regroup's separate webhook (not covered here).
