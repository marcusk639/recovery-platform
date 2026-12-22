# Rent refunds and disputes: what a person handles

The code answers disputes, reverses the house's share and pays it back on its own (design:
[rent-refunds-and-disputes-design-2026-11-29.md](../launch-readiness/rent-refunds-and-disputes-design-2026-11-29.md),
§3; the mechanics are in `regroup/functions/docs/billing-and-rent.md`, "Rent refunds and disputes"). This runbook covers what it
leaves to a person: the design's §4 items and the cases the merged code hands to support. It replaces the manual
runbook proposed in #341 ("S6, OPS half").

**Who:** platform support, the inbox `admin@regroup-app.com` (owner, 2026-11-29; `SUPPORT_EMAIL`). Operators reach it
from the app's refusal messages. **Where:** the Stripe Dashboard of Regroup's platform account (`acct_1GfryQKsstp3aqoP`),
the Firestore records named below (read them as in `regroup/functions/docs/live-reads.md`), and the function logs.

**Settings this runbook assumes** (go-live runbook): Smart Disputes auto-respond is **off** on the platform and Connect
dispute settings (step 5c; owner, 2026-12-02), so a dispute nobody answers by its deadline is lost; the live platform
webhook sends `charge.dispute.funds_withdrawn` and `refund.failed` (M2).

## Daily: what to look at

- **Disputes Stripe is still waiting on.** The Dashboard's disputes list, the ones awaiting a response. For each one with a
  deadline in the next 3 days, check which case below it is. A rent dispute is normally answered by
  `submitPaymentDisputeEvidence` (hourly) once its deadline is 72 hours away or less.
- **Error-level logs** from `submitpaymentdisputeevidence`, `refundpaybackretry`, `abandonedcheckoutsweep` and
  `stripeevents` (Gen2 service names are lowercased). Alerts for these come with plan item M4.

## A dispute on an operator's subscription invoice (not rent)

Its record (`paymentDisputes/{disputeId}`) has `evidenceState: 'manual'`. The code never answers it. With auto-respond
off, answer it in the Dashboard before the deadline, or accept it. Evidence: the operator's checkout and the
subscription's invoices. Regroup absorbs the dispute fee (owner, 2026-11-29).

## A rent dispute the job couldn't answer

`paymentDisputes/{disputeId}` still `evidenceState: 'pending'` with `evidenceAttempts` ≥ 1 and `evidenceLastError` (a
Stripe error type and code). In its last 24 hours the job answers with the bare ledger if the full answer fails again.
If the deadline is near and it is still pending, look at the error in the logs, then answer it in the Dashboard with
the same neutral facts the code sends: the resident's name and email, the move-in date, the disputed payment and any
refund, "Room rent for shared residential housing". Never the house's name, recovery or health details, check-ins,
chores, drug tests or intake. A lease goes only if house money staff attached it to that dispute (owner, 2026-11-29).

## Files house staff attach to a rent dispute

The house's owner or a manager can add a lease, messages with the resident or another document to a rent dispute
from the Payment Dashboard ("Add evidence"), while the dispute still awaits Regroup's answer. The app shows the
deadline and when Regroup sends its answer (72 hours before the deadline, or 5 days after the dispute opened,
whichever is first; files stop being taken 5 minutes before that, `details.reason: 'answer-in-progress'`). The record lists them in `staffEvidence`; what became of each is in `staffEvidenceFiles`
(`stripeFileId`, or `rejected` with the reason). One file per kind, PDF, JPEG or PNG, 4.5 MB together.

- **Staff ask to add a file after the answer was sent, or to a closed dispute:** the app refuses, naming support. Stripe
  takes one answer per dispute, so it can't be added; if the dispute is still `needs_response` in the Dashboard (the
  job's submission failed), add it there.
- **Staff ask to replace or remove a file:** nobody can, by design (the rules refuse it, so a file can't change after
  it was attached). If it shouldn't go to the issuer and the answer isn't sent yet, delete the entry from
  `staffEvidence` in the console before the job submits; afterwards it's in the issuer's hands.
- **A file shows "Not sent":** Stripe refused it (`stripe_refused`: often a PDF Stripe can't read, or too many pages)
  or it was gone from Storage. The answer went without it.
- Files are read only by the server (`houses/{houseId}/dispute-evidence/{disputeId}/`); open one from the Storage
  console if you need to see it. They can hold a resident's details: don't copy them anywhere else.

## Pre-arbitration and arbitration

Stripe emails the platform. Rare, with separate fees, and a judgment call: decide whether the amount justifies the fee.
The code doesn't take part in either stage.

## A payment whose refund failed

The owners got a push saying the refund didn't reach the resident, the money went back to Regroup, and the rent went
back on the resident's balance. After a refund to the card fails, Stripe refuses another refund of that charge, so the
app refuses one too and sends the operator here (`details.reason: 'refund-failed'`).

- The house is paid back on its own: `refundPaybacks/{refundId}` goes from `owed` to `paid`. See the next section if it
  stays owed.
- The resident still has to be refunded another way. That is the house's decision and the house's money (the code
  returned the house's share to it); help the operator with what Stripe shows, but don't refund from the platform.

## A payback still owed after 3 days

The log `refund_payback.overdue` (error level, refund id and amount) means `refundPaybacks/{refundId}` is still
`owed`. Its `lastErrorCode` says why. Usually it is `balance_insufficient`: the platform's available balance can't
cover the transfer yet. Top up the platform balance or wait for pending funds; the hourly `refundPaybackRetry` then pays
it with the same key. If the error is about the house's account (closed, restricted), contact the operator; the record
stays owed until the transfer is made.

## A disputed payment the operator wants refunded

The app refuses it and sends the operator here (owner, 2026-12-01): refunding while the bank's dispute runs can pay the
resident twice. Stripe keeps a charge marked disputed even after the dispute closes, so the app never refunds it, won
or lost. Wait for the dispute to close. If the house lost it, the resident already has the money back. If it won and
the house still wants to refund, refund it in the Dashboard; the `charge.refunded` webhook reverses the house's share
as for any refund.

## A refund after the house disconnected its bank account

The app refuses a payment whose charge no longer transfers to the house's connected account: there is no transfer left
to reverse in the app's terms. Decide in the Dashboard. A refund made there may not get the house's share back
automatically (the original transfer went to the old account), so settle it with the operator first.

## A negative balance whose bank debit fails

The platform is liable for a connected account's losses (`losses.payments: application`), so Stripe takes them from the
platform when the house's bank debit fails. Collecting from the house is a person's job: contact the operator.

## Repeat disputers or fraud patterns

A product decision about a resident, made with the house. Look for several disputes from one resident, or disputes
right after move-out. Nothing in the code flags these.
