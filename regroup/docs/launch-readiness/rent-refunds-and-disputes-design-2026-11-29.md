# Regroup rent refunds and disputes: automation design

**Date:** 2026-11-29. **Status:** approved by the owner on 2026-11-29, with the decisions in §9. **Code cited at:**
`origin/main` `731d41a7`, before any of this was built; line numbers may have moved since. Stripe docs were read with
`stripe docs` (CLI 1.54.0), and the pricing pages were scraped on 2026-11-29. The design itself made no live or
test-mode Stripe calls; #354 later checked its central assumption in test mode (§2).

**Launch plan:** row S17 of [plan-regroup-2026-11-27.md](../../../docs/launch-readiness/plan-regroup-2026-11-27.md)
(it replaces the manual runbook proposed in #341, "S6, OPS half").

Owner rule: "Whichever method allows for full automation and also makes sense for the product and monetization policy."

## Implementation status (2026-12-03)

| Step (§6)                         | PR                                                                                               | Commit on `main` | State                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------ |
| 1. Platform-neutral reversals     | #346                                                                                             | `e8e06a95`       | Merged                                                                                     |
| 1. Test-mode check of the premise | #354 (RENT-060)                                                                                  | `3c98dd6d`       | Merged: the transfer is the full charge, and a full card refund reverses $992.50 of $1,000 |
| 2. Dispute lifecycle              | #347, landed on `main` as #349 (#347 was squash-merged into its stacked base branch, not `main`) | `cbda2401`       | Merged                                                                                     |
| 3. Automated evidence             | #360 | `bb731581` | Merged |
| 3b. Staff evidence upload         | this PR | — | In review: Payment Dashboard "Add evidence", Storage rules, `listPaymentDisputeEvidence` / `attachPaymentDisputeEvidence` |
| 4. House refunds (owner, manager) | #358 | `4531c3c1` | Merged, with refunds that fail later (owed paybacks, retried) |
| 5. Runbook for the human items    | this PR | — | `regroup/docs/operations/rent-refunds-and-disputes-runbook.md` |

None of it is live until the production functions deploy (plan B1). The live platform webhook endpoint also needs
`charge.dispute.funds_withdrawn` added (plan M2; `billing-go-live-runbook.md` already lists it).

## 1. Recommendation

| Question                                                       | Answer                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who owns disputes                                              | **The platform, through code.** Destination charges leave no other choice (§3). A webhook assembles evidence, stages it, and submits it before the deadline. Nobody watches the Dashboard.                                                                                  |
| Who owns refunds                                               | **House money staff (owner and manager) through a new callable.** Platform support keeps the Dashboard for escalations. Both paths run the same webhook policy.                                                                                                             |
| Who pays the Stripe dispute fees ($15 received, $15 countered) | **The platform** (owner decision, §9). It is the simplest option and needs no change to the operator terms. The fees are a cost of the margin; watch the dispute rate.                                                                                                      |
| What the house carries on a refund or a lost dispute           | **The refunded or disputed rent, plus Stripe's processing cost on it.** The platform gives up its margin on that part and comes out at zero. This follows the existing policy that the house bears processing (`RENT_FEE` docblock, `config.ts`).                           |
| Smart Disputes                                                 | **Not the primary path.** It costs 30% of the disputed amount on a win, which is $240 on $800 rent. Our own API submission costs $15, and that fee comes back on a win. Smart Disputes auto-respond stays on only as a backstop, if test mode confirms how it behaves (§6). |
| Charge model                                                   | **Keep destination charges, without `on_behalf_of`.** No alternative moves dispute ownership in a way that helps (§5).                                                                                                                                                      |

Worked example, $1,000 card rent. The fee is $36.80: margin $7.50, plus the Stripe cost estimate of $29.00 + $0.30. Full
refund or lost dispute:

|                                                              | House   | Platform                                  |
| ------------------------------------------------------------ | ------- | ----------------------------------------- |
| Before #346 (`houseNetShare` reverses $963.20)               | $0      | −$29.30 (processing paid, never returned) |
| **Adopted** (reverse $1,000 − $7.50 = $992.50)               | −$29.30 | $0, before dispute fees                   |
| Stripe default `reverse_transfer` (reverses the full $1,000) | −$36.80 | +$7.50                                    |

On a dispute the platform also pays $15 if it wins (the countered fee comes back) and $30 if it loses. For ACH at
$1,000 (fee $7: $2 margin and a $5 cost cap), the house returns $998.

## 2. Evidence for each claim

**Charge shape (verified in code).**

- `createPaymentIntent` sets `transfer_data.destination` and `application_fee_amount`, with no `on_behalf_of`
  (`regroup/functions/src/callable/payments.ts:242-275`). `scheduledRentCollection.ts:267-282` does the same
  off-session.
- The fee is margin plus estimated Stripe cost (`util/rentFee.ts`, `computeApplicationFee`). The rates are in `RENT_FEE`
  (`config.ts`): card 0.75% + 2.9% + 30¢; ACH $2 + 0.8% capped at $5. The platform earns that margin plus the operator
  subscription (`SUBSCRIPTION_TIERS`). It earns nothing else on rent.
- House accounts are created with `losses.payments: "application"`, `fees.payer: "application"` and the Express
  dashboard (`util/connectAccountLifecycle.ts:33-51`; v2 `losses_collector: "application"` at `:89-105`). The platform
  therefore carries negative balances, and Express houses never see the charge.

**Destination-charge mechanics (Stripe docs).**

- Disputes on destination charges debit the platform, "with or without `on_behalf_of`", for both the amount and the
  fees. The platform responds through its own account. https://docs.stripe.com/connect/disputes
- With `application_fee_amount`, "the full charge amount is immediately transferred … the application_fee_amount … is
  then transferred back to the platform". So `transfer.amount` is the full charge, and a reversal can recover up to 100%
  of it from the same transfer. **No account debit is needed** (account debits would cost 1.5% of debit volume and need
  the house's legally binding consent: https://docs.stripe.com/connect/account-debits,
  https://stripe.com/connect/pricing). Source: https://docs.stripe.com/connect/destination-charges?platform=react-native,
  "Collect fees". **Confirmed in test mode by #354:** a $1,000 card charge with `application_fee_amount` 3680 transferred
  100000 to the connected account, and a $500 ACH charge transferred 50000.
- `refund_application_fee=true` pushes the fee to the **connected account**, not to the resident. `reverse_transfer` on
  a full refund reverses the whole transfer. Same page, "Issue refunds".
- Stripe does not return its processing fees on a refund: "Stripe's processing fees from the original transaction
  aren't returned". https://docs.stripe.com/refunds
- PaymentIntent metadata is copied to the Charge once, at creation, so `charge.metadata.houseId` in
  `handleDisputeCreated` is valid. https://docs.stripe.com/metadata

**Fees (stripe.com/pricing and support article, 2026-11-29).**

- Dispute received fee: $15. Dispute countered fee: $15, "for each dispute you respond to manually", returned if you
  win and waived when Smart Disputes counters. Smart Disputes: "30% of the disputed amount for each dispute you win".
  Sources: https://stripe.com/pricing, https://support.stripe.com/questions/june-2025-pricing-updates-for-disputes
- The pricing page's footnote "Connect users may not pass dispute fees to Connected Accounts" belongs to the **Issuing**
  dispute fee (disputes on cards a platform issues), not to Payments disputes. It does not show that payment dispute
  fees can't be passed on. The platform absorbs them by the owner's choice (§9), not because Stripe requires it.
- Smart Disputes works for destination charges. Its fee can be passed to connected accounts through account debits.
  https://docs.stripe.com/disputes/smart-disputes/auto-respond, https://docs.stripe.com/connect/smart-disputes-fee-passthrough
- ACH disputes "are final and can't be contested", and "Stripe doesn't refund the dispute fee". The ACH fee amount was
  not checked. https://docs.stripe.com/payments/ach-direct-debit, "Disputes"

**The evidence API.** `POST /v1/disputes/{id}` takes an `evidence` hash (150,000 characters in all) and `submit`
(`false` stages the evidence). Files are uploaded with purpose `dispute_evidence`. Responses are due in 7–21 days, and
the decision comes in 60–75 days. Sources: https://docs.stripe.com/api/disputes/update,
https://docs.stripe.com/disputes/how-disputes-work. `intended_submission_method` exists in the current API, but not in
the pinned `stripe@20.3.1` types, so the plan does not use it. `enhanced_evidence` (Visa CE 3.0) is in the pinned SDK,
but it needs a purchase IP or device ID, and we capture neither.

**Gaps in the code at `731d41a7`**, and where each was closed:

1. The house notice said "Please respond promptly", which the house cannot do (`webhooks/stripeWebhook.ts:886-893`).
   Closed by #349: the notices never ask the house to respond.
2. Only `charge.dispute.created` and `.closed` were subscribed (`docs/launch-readiness/billing-go-live-runbook.md:68`).
   The reversal ran only on `created` with a funds-withdrawn status (`transferReversals.ts:33-38, 201`). An inquiry
   (`warning_*`) that later escalates might never be reversed. The docs don't say whether escalation reuses the dispute
   object. `charge.dispute.funds_withdrawn` covers both cases, and it is the trigger of Stripe's own "recover dispute
   funds when withdrawn" Workflow (connect/disputes). Closed in code by #349; the live endpoint still needs the event
   (plan M2).
3. A lost dispute never put rent back on the resident's balance. Only refunds did (`refundRestore.ts:14-50`). The
   resident got their money back, but `rentOwed` still showed the rent as paid. Closed by #349.
4. Every refund cost the platform its processing fee (`houseNetShare`, `transferReversals.ts:41-48`). That contradicted
   the "house bears processing" policy. Closed by #346.
5. Nothing submits evidence, and every dispute times out as a loss unless someone answers it in the Dashboard. Open:
   step 3.

**Evidence already in Firestore** (none of it reveals recovery status):

| Stripe field                              | Source                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `customer_name`, `customer_email_address` | `guests/{guestId}` `firstName`/`lastName`/`email` (`entities/Guest.ts:106-109`)                                                                                                                                                                                                        |
| `product_description`                     | Fixed neutral text: "Monthly room rent, shared residential housing, {house name}, period {month}". Never "sober", "recovery" or "treatment".                                                                                                                                           |
| `service_date`                            | Rent period or payment date; `moveInDate` (`Guest.ts:127`)                                                                                                                                                                                                                             |
| `uncategorized_text`                      | The ledger: resident since {moveInDate}; N earlier succeeded rent payments from the same resident record (`payments` where `guestId`, status succeeded), with dates, amounts and method; "receipt emailed {date}" (receipt email at `stripeWebhook.ts:674-681`); refunds already given |
| `receipt`                                 | Optional later step: a generated PDF of the receipt email                                                                                                                                                                                                                              |
| `service_documentation`                   | Lease: `documents` with `category: 'lease'` and `guestId` (`mobile/src/entities/Document.ts`). Only when house money staff attach it to that dispute (§8, §9).                                                                                                                         |
| Not used                                  | Meeting check-ins, chores, house meetings, drug tests, intake. All of it is health or recovery data.                                                                                                                                                                                   |

## 3. What is automated

**Disputes.** All of this runs from the webhook plus one scheduled job.

1. **On `charge.dispute.created`** (and on `funds_withdrawn` if it arrives first), upsert `paymentDisputes/{disputeId}`.
   Not `disputes`: that name already means house disputes (`activities/disputeNotifications.ts`,
   `scheduled/disputeUpdates.ts`). The record holds the house, the payment, the amount, the reason, the method, `status`
   and `dueBy`. Mark the payment `disputed`.
   - Card chargeback or inquiry: build the evidence (§2), call `disputes.update({ evidence, submit: false, metadata })`,
     and send the "created" notice.
   - ACH: nothing can be contested. Send the "final" notice and restore rent at once, as on a lost card dispute.
2. **On `charge.dispute.funds_withdrawn`**, reverse the house's share under the new policy. The step is idempotent per
   dispute id.
3. **Scheduled `submitPaymentDisputeEvidence`** (hourly) takes records that are staged and not submitted, with
   `dueBy − now ≤ 72h` or staged for at least 5 days.
   - It rebuilds the evidence so that anything the house uploaded is included, then calls
     `disputes.update({ evidence, submit: true })` and records `submittedAt`.
   - Before acting it checks `evidence_details.submission_count` and the status, so a crash cannot submit twice.
   - It always counters card chargebacks and inquiries. On rent amounts the expected value is positive even at low win
     rates (it risks $15 to recover hundreds).
4. **On `charge.dispute.closed`:**
   - `won`: return exactly what was reversed (`restoreTransferAfterWonDispute`) and send the "won" notice.
   - `lost`: restore `rentOwed` and send the "lost" notice. The cap is shared with refunds:
     `refundRestoredCents + disputeRestoredCents ≤ rentAppliedAmountCents`.
   - `warning_closed`: close the record quietly.
5. **Alerts.** A daily digest of open, failed and anomalous disputes goes to `SUPPORT_EMAIL`. Anomalies are a missing
   payment doc, a missing transfer, or a submit error.

Steps 1 (without evidence), 2 and 4 are built (#349). The evidence, the scheduled submit and the digest are step 3.

**Refunds.**

- New callable `refundRentPayment`. Only house money staff may call it: owner or manager, through
  `assertHouseMoneyStaff` (`util/houseAuth.ts:46-67`). Peer leaders and residents are refused, as on every money screen.
- Preconditions:
  - the payment belongs to this house;
  - the charge's transfer destination is still `house.stripeAccountId`;
  - the payment is not disputed (Stripe rejects that anyway);
  - the amount is at most the refundable remainder.
- The callable sets an idempotency key and refund metadata `{houseId, initiatedByUid, reason}`. It does **not** set
  `reverse_transfer`, so Dashboard and app refunds follow one policy, applied in `reverseTransfersForRefunds`.
- It writes an audit doc and sends a push to the owner when a manager refunds.
- The existing webhook restores `rentOwed` (`refundRestore.ts`).

**House notices.** Pushes go only to money staff (`sendFcmToHouseAdmins`, `util/notifications.ts:158`). No resident
names appear on the lock screen.

- **Inquiry:** "A resident's bank asked about a $X rent payment from {date}. Regroup is answering it for you. No money
  has moved."
- **Created (card):** "A resident's bank disputed a $X rent payment from {date}. Regroup is contesting it for you, and
  nothing is needed from you. $Y has been taken back from your balance until the bank decides, which can take 2–3
  months; you get it back if we win. To strengthen the case, tap to add the lease or messages as dispute evidence by
  {submit date}." The tap opens an upload tied to this dispute (part of step 3), so a file reaches the bank only when
  the house picks it for that purpose.
- **ACH:** "A resident's bank reversed a $X bank payment from {date}. Bank reversals are final. $Y was taken back from
  your balance, and $X is back on the resident's balance so you can collect it."
- **Won:** "Dispute won: the $Y for {date}'s rent is back in your balance."
- **Lost:** "The bank sided with the resident on the $X payment from {date}. The $Y stays deducted, and $X is back on
  the resident's balance. Regroup paid the bank's dispute fees."
- **Refund:** "{Name of staff member} refunded $X of the {date} payment. $Y comes out of your balance: the refund, less
  Regroup's fee, plus Stripe's processing cost, which Stripe doesn't return."

## 4. What stays human, and why

- **Pre-arbitration and arbitration:** rare, carrying separate fees, and a judgment call. Stripe emails the platform
  about them.
- **Refunds after a house disconnects** (the transfer destination no longer matches, or the account is closed): no
  transfer is left to reverse. Platform support decides in the Dashboard, and the callable refuses these.
- **Negative balances whose bank debit fails:** the platform is liable (`losses.payments: application`), so collecting
  is a person's job.
- **Repeat disputers or fraud patterns:** a product decision about a resident.
- **Anomalies from the daily digest.**

## 5. Alternatives (only where they change dispute ownership)

- **`on_behalf_of`:** no change. The platform is still debited and still responds (connect/disputes table). It also
  makes the house merchant of record, which the `RENT_FEE` docblock already rejects.
- **Direct charges, or Standard / full-dashboard accounts:** the house's balance is debited and the house responds,
  through its Dashboard or embedded components. Against that:
  - Houses would need merchant onboarding (`card_payments`). The v2 recipient configuration cannot hold it
    (`connectAccountLifecycle.ts:62-82`).
  - Saved resident payment methods live on the platform customer (`scheduledRentCollection.ts:267-270`) and would have
    to be cloned to every house.
  - The fee model, the webhooks (moving to the Connect endpoint), the refund code and the reversal code would all be
    rebuilt.
  - Every house would have to answer its own disputes, which is the opposite of full automation, unless it paid Smart
    Disputes' 30%.
  - Cost: several PRs plus re-onboarding. **Do not switch.**

## 6. Implementation plan (PR-sized; regroup/functions unless noted)

1. **`fix(regroup-functions)`: platform-neutral reversals.** Done: #346 (`e8e06a95`), with the premise confirmed in test
   mode by #354 (`3c98dd6d`).
   - Split `computeApplicationFee` into `{ totalCents, marginCents }` and write `metadata.platformMarginCents` in both
     PaymentIntent creates.
   - New `houseShareToReverse(amount, charge)` = `amount × (charge − margin) / charge`, capped at what is left on the
     transfer. Charges without the metadata fall back to `houseNetShare` (the platform absorbs, which is safe). Use it in
     the refund and dispute paths.
   - Tests: card, ACH flat and ACH-rate cases; partial and full; rounding over several partial refunds that sum to at
     most the transfer; the legacy fallback; refund followed by dispute on one charge; metadata present on both creates.
2. **`fix(regroup-functions)`: dispute lifecycle.** Done: #347, on `main` as #349 (`cbda2401`).
   - Route `charge.dispute.funds_withdrawn` to the reversal. Add the `paymentDisputes` record, the lost-dispute rent
     restore with the shared cap, ACH-final handling and the new notice copy.
   - Add `funds_withdrawn` to the webhook event list in `billing-go-live-runbook.md` (a Dashboard step at go-live).
   - Tests: routing; idempotency across replays; escalated inquiry (`created` as `warning_needs_response`, then
     `funds_withdrawn`); restore cap with refund plus lost dispute; ACH; notice text has no names; peer leaders get
     nothing.
3. **`feat(regroup-functions)`: automated evidence.** Done: #360 (`bb731581`). Staff files (PR 3b, `feat(regroup)`):
   house money staff add a lease, messages with the resident or another document to a rent dispute still awaiting
   its answer, from the Payment Dashboard. One file per kind (each kind fills one Stripe evidence field), PDF, JPEG or
   PNG, 4.5 MB together; Storage rules and the attach callable both check; `functions/CLAUDE.md` "Dispute evidence".
   - Add the `buildDisputeEvidence` mapper (pure, with Firestore reads injected), staging at `created`, and the hourly
     `submitPaymentDisputeEvidence`. Add the function to `ALL_FUNCTIONS` / `deployList.test.ts`.
   - Tests: the mapper per reason (fraudulent, product_not_received, unrecognized, duplicate, general); a privacy test
     that the evidence never contains recovery terms or meeting, chore or check-in data; scheduler selection and
     double-submit guard; a Stripe error leaves the record retryable.
   - Test-mode run: dispute card 4000000000000259, inquiry card 4000000000001976, outcomes with `winning_evidence` /
     `losing_evidence` (https://docs.stripe.com/testing#disputes). (Smart Disputes auto-respond: decided off by the
     owner, 2026-12-02, so no backstop test is needed; see below.)
4. **`feat(regroup-functions)` + `feat(regroup-mobile)`: house refunds.** Not started.
   - `refundRentPayment` plus a "Refund" action in `PaymentDashboard`, money staff (owner and manager) only.
   - Tests: peer leader, resident and other-house callers are refused; destination mismatch; disputed payment; amount
     bounds; idempotent replay; manager refund pushes the owner; rules for the audit doc.
5. **`docs(regroup)`: one short runbook** covering the human items in §4, replacing the manual runbook proposed in PR
   #341 "S6, OPS half". Items 1–3 there become code. Items 4–5 are settled here. Item 6 (the support inbox) stands: the
   inbox is `admin@regroup-app.com` (owner, 2026-11-29). Not started.

## 7. Risks

- **House balance goes negative** after a reversal when the money was already paid out. Platform liability makes the
  reversal succeed (connect/disputes), and Stripe then debits the house's bank if `debit_negative_balances` is on.
  Confirm that setting on new v1 and v2 accounts in test mode. If the debit fails, the platform carries the loss.
- **The processing cost is an estimate.** On Amex the house pays what it was charged, and the platform absorbs the
  rest. This is already accepted in `RENT_FEE`.
- **Dispute fees against margin.** A lost dispute costs the platform $30, about four $800 card payments' worth of margin
  ($6 each). Watch the dispute rate. ACH has no countered fee and cannot be contested.
- **Smart Disputes and staged evidence.** Decided (owner, 2026-12-02): auto-respond is OFF on the live account, in both
  the Payments and Connect dispute settings (billing go-live runbook step 5c, plan M2 (f)). Stripe accepts one answer per
  dispute, and ours is the neutral ledger.
- **Evidence privacy.** The mapper is the one place that decides what leaves for the card issuer. Keep it pure and
  tested.

## 8. Owner question the rule couldn't settle (answered, §9)

**Should the resident's uploaded lease (`documents`, category `lease`) go to the card issuer automatically?**

- For: a lease is the strongest proof of service for rent.
- Against: a sober-living lease can disclose recovery status to Stripe and the issuer, which is health data that the
  platform's privacy rule guards.
- Default in this plan, and the owner's answer: attach only files the house adds on purpose through the dispute
  notice. Everything else in the evidence is the neutral ledger.

## 9. Coordinator corrections and owner decisions (2026-11-29)

- **Correction:** the stripe.com/pricing footnote "Connect users may not pass dispute fees to Connected Accounts"
  belongs to the **Issuing** dispute fee (disputes on cards the platform issues), not to Payments disputes. It does not
  show that payment dispute fees cannot be passed on. §1 and §2 no longer rely on it.
- **Owner: the platform absorbs Stripe dispute fees** (simplest, no operator-terms change; watch the dispute rate). The
  house still returns rent + processing on a refund or lost dispute (§1 "Adopted").
- **Owner: the lease is attached only when house money staff add it** to that dispute (§8 default). Automatic evidence
  stays neutral.
- **Owner: in-app refunds are for the owner and managers** (step 4), not peer leaders or residents.
