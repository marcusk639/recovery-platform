# Rent collection alerts (phoenix-cleanhouse)

`scheduledRentCollection` deliberately does **not** fail the Cloud Scheduler job for
conditions that need a human but are not urgent. A permanently red scheduled job gets
ignored, which reproduces the silence the signals exist to break. The job goes red only
for charge failures, which are actionable immediately.

That trade is only sound if the ERROR logs below actually reach someone. **At the time
this was written, this project had no alert policies, no log-based metrics and no
notification channels** — a repo-wide search found none. So these logs went nowhere.
Create them, or the non-throwing design is just a quieter silence.

## What must alert

| Log message                                            | Means                                                                                                                                                      | Urgency   |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `rentAttempts: attempts need reconciliation`           | A charge's Stripe outcome is unknown. Money may have moved with no ledger entry.                                                                           | Same day  |
| `staleAttempts:` (any)                                 | An in-flight or `charged` attempt passed 10 days and Stripe was asked: still holding (money may have moved), released (no money moved, or applied), or Stripe or the flag write failed. Since 2026-12-12 nothing is released by age alone. | Same day  |
| `rentApplied:` (any)                                   | A reconciled charge whose payment never lowered `rentOwed` past 3 days (`rentNotApplied`), or its payment or flag could not be read or written. The charge holds until applied. | Same day  |
| `residentPaymentHolds:` (any)                          | A resident's own payment held past 10 days, an abandoned one that could not be canceled, or a run that skipped a resident because their payments could not be re-read or one could not be canceled. | Same day  |
| `chargedEscalation:` (any)                             | Stuck `charged` attempts of guests not charged that run could not be escalated, so the manual-payment cap keeps counting them. | Same day  |
| `scheduledRentCollection: some payments failed`        | One or more charges threw. The job also goes red for this.                                                                                                 | Immediate |
| `rentAttempts: attempt failure write failed`          | An attempt's failure or skip could not be written; it stays `pending` and holds until the stale check.                                                       | Same day  |
| `rentAttempts: payments need manual reconciliation`    | A captured payment was quarantined and `rentOwed` was never decremented. Money moved; the balance did not. Highest urgency of the four.                    | Same day  |
| `scheduledRentCollection: reconciliation sweep failed` | A sweep could not run, so its count is unknown rather than zero. Collection still charged residents; the diagnostic is blind until this clears.            | Same day  |

## Create the metric and policy

Replace `CHANNEL_ID` with a notification channel from
`gcloud alpha monitoring channels list --project=phoenix-cleanhouse`.

```bash
PROJECT=phoenix-cleanhouse

# One log-based metric covering the reconciliation + staleness signals.
# Created before 2026-12-15? The filter changed (stale releases were replaced by
# Stripe checks): run this with `update` in place of `create`.
gcloud logging metrics create rent_reconciliation_needed \
  --project="$PROJECT" \
  --description="Rent attempts or payments needing reconciliation, stale or unapplied holds, resident payment holds, escalation failures, or a sweep that could not run" \
  --log-filter='resource.type="cloud_run_revision"
AND resource.labels.service_name="scheduledrentcollection"
AND severity>=ERROR
AND (jsonPayload.message:"attempts need reconciliation"
     OR jsonPayload.message:"payments need manual reconciliation"
     OR jsonPayload.message:"staleAttempts:"
     OR jsonPayload.message:"rentApplied:"
     OR jsonPayload.message:"residentPaymentHolds:"
     OR jsonPayload.message:"chargedEscalation:"
     OR jsonPayload.message:"attempt failure write failed"
     OR jsonPayload.message:"reconciliation sweep failed")'

cat > /tmp/rent-recon-policy.json <<'JSON'
{
  "displayName": "regroup: rent attempt needs reconciliation",
  "combiner": "OR",
  "conditions": [{
    "displayName": "any reconciliation or staleness ERROR in 24h",
    "conditionThreshold": {
      "filter": "metric.type=\"logging.googleapis.com/user/rent_reconciliation_needed\" AND resource.type=\"cloud_run_revision\"",
      "comparison": "COMPARISON_GT",
      "thresholdValue": 0,
      "duration": "0s",
      "aggregations": [{ "alignmentPeriod": "86400s", "perSeriesAligner": "ALIGN_SUM" }]
    }
  }],
  "notificationChannels": ["projects/phoenix-cleanhouse/notificationChannels/CHANNEL_ID"]
}
JSON

gcloud alpha monitoring policies create --project="$PROJECT" \
  --policy-from-file=/tmp/rent-recon-policy.json
```

## Verify it fires

Do not assume. Write a doc into `rent-collection-attempts` with
`needsReconciliation: true` in a non-production project, let the daily job run (or invoke
it), and confirm the metric increments and the channel receives it. An alert policy that
has never fired is indistinguishable from one that cannot.

## Counts the job computes but does not act on

`runRentCollection` returns `needsReconciliationCount` in its summary. Nothing consumes
it — the scheduler callback inspects only `failureCount`. That is intentional for the
reason at the top, but it means the summary is diagnostic, not a control signal. If you
would rather have the job go red, change the throw condition in the `onSchedule`
callback; just accept that it will stay red until a human clears every flagged attempt.

The summary carries two such counts, `needsReconciliationCount` (attempts) and
`paymentsNeedingReconciliationCount` (payments). Each has three states: a number is
the count found, `0` is none found, and `null` means that sweep itself failed and the
count is unknown, which is not the same as none. A sweep failure is logged at error
level ("reconciliation sweep failed", with `sweep: attempts` or `payments`) and the
day's collection continues, so look for that log line rather than for a failed job.

## Resolving a flagged attempt (clearing the flag is not resolving it)

A flagged attempt keeps holding its amount until the money question is settled, and
`needsReconciliation` is only the alert: setting it back to `false` silences the sweep
for that attempt but releases nothing (the scheduler re-flags a hold it finds cleared).

- **Stripe moved money, or may have** (the attempt's `staleCheck.status` is `succeeded`,
  `processing`, `requires_action`, `requires_capture` or unknown; or `rentNotApplied:
  true`, meaning Stripe said `succeeded` and the webhook never lowered `rentOwed`): the
  attempt holds until `payments/{paymentIntentId}` has `rentApplied`. Resolve it by
  getting the payment applied: resend its `payment_intent.succeeded` event (Stripe
  Dashboard, Developers, Events, or `stripe events resend <evt_…>`). A failed delivery
  released its claim (`markEventFailed`), so the webhook processes it again and applies
  it. Until then autopay won't charge that amount again, **and the resident can't pay
  that amount by hand either**: the manual-payment cap (`rent/inFlightCap.ts`) counts
  it, so the app tells them autopay is still processing.
- **No money moved** (`staleCheck.status` is `canceled`, `requires_payment_method` or
  `no_payment_intent`): the scheduler has already released it, and so has the cap.
  Clear the flag once you've checked.
- **No PaymentIntent at all** (`status: pending`, a `failureReason`, no `paymentIntentId`:
  the create threw an unknown error, so `markRentAttemptFailed` flagged it): there is no
  `payment_intent.succeeded` to resend. It clears itself: once it is 24 hours old, the
  next daily run searches Stripe by `metadata["rentAttemptId"]`. Nothing found releases
  it (`staleCheck.status: no_payment_intent`), for autopay and for the resident's cap;
  a PaymentIntent found is handled as above, by its status. No action is needed unless
  it is still flagged after that run.
- **A resident's own payment** (`residentPaymentHolds: could not close a record Stripe
  has no payment for, not charging`): a record with no PaymentIntent couldn't be closed
  safely (the write failed, or the resident re-tapped and it changed meanwhile), so
  autopay skipped that guest for the run. The next run decides again; nothing to do
  unless it repeats.

## Guests skipped because the house is not ready

Before recording an attempt, the job looks up the house's Connect destination
(`createRentDestinationLookup` in `scheduled/rentDestination.ts`). If the house is
missing, has no `stripeAccountId`, or its `stripeStatus` is not `active`, the guest
is **not charged**, nothing is left in flight, and the job logs at WARN:

- per guest: `scheduledRentCollection: house cannot receive rent yet, not charging`
  (`guestId`, `houseId`);
- once per run, if any were skipped:
  `scheduledRentCollection: guests not charged, house cannot receive rent`, with
  `notChargedHouseNotReadyCount`.

The summary returns `notChargedHouseNotReadyCount` too. It is not a job failure (an
operator who hasn't finished Stripe onboarding is a normal state) and it is WARN, so
the ERROR-level metric above does not count it. That rent is simply uncollected
until the house is `active`. If you want to see it, add a separate WARN-level
log-based metric on the run-level message rather than widening the alert above.
