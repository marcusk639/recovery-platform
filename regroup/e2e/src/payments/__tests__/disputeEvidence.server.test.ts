// Dispute evidence against real Stripe test-mode disputes (disputes PR 3): the
// webhook stages the neutral rent ledger on charge.dispute.created, and the hourly
// submitPaymentDisputeEvidence job submits it once due. Also records what Stripe
// shows about Smart Disputes on such a dispute, for the backstop decision.
// Run with: npm run test:payments -- disputeEvidence
import type Stripe from 'stripe';
import { callAs } from '../harness/callables';
import { adminDb, seedConnectedHouse, seedOperator, seedResident, SeededHouse } from '../harness/fixtures';
import { deliverType, docData, nowS } from '../harness/flows';
import { assertSafeTarget } from '../harness/guards';
import { confirmWithCard, paymentIntentId } from '../harness/payWithTestCard';
import { runScheduledJob } from '../harness/scheduledJob';
import { waitFor } from '../harness/waitFor';

let stripe: Stripe;
let house: SeededHouse;

beforeAll(async () => {
  stripe = await assertSafeTarget();
  house = await seedConnectedHouse(await seedOperator());
});

/** The Smart Disputes fields, read on an API version that has them. */
async function smartDisputes(id: string): Promise<Record<string, unknown>> {
  const d = (await stripe.disputes.retrieve(id, {}, { apiVersion: '2026-11-18.endive' })) as unknown as Record<
    string,
    unknown
  >;
  return { smart_disputes: d.smart_disputes, intended_submission_method: d.intended_submission_method };
}

it('stages the ledger at created, submits it when due, and never sends recovery data', async () => {
  const r = await seedResident(house, { rentOwed: 80000 });
  const since = nowS() - 5;
  const res = await callAs(r.uid, 'createPaymentIntent', {
    guestId: r.guestId,
    houseId: r.houseId,
    amount: 80000,
    idempotencyKey: `${r.guestId}-${r.houseId}-dispute-evidence`,
    paymentMethodType: 'card',
  });
  if (res.errorCode) throw new Error(`createPaymentIntent: ${res.errorCode}: ${res.errorMessage}`);
  const secret = (res.data as { clientSecret: string }).clientSecret;
  const pi = paymentIntentId(secret);
  await confirmWithCard(stripe, secret, 'pm_card_createAutoRepresentmentEligibleDispute');
  await deliverType(stripe, { since, objectId: pi, type: 'payment_intent.succeeded' });

  const intent = await stripe.paymentIntents.retrieve(pi);
  const dispute = await waitFor(
    async () => (await stripe.disputes.list({ charge: intent.latest_charge as string })).data[0],
    (d) => !!d,
    90000,
  );
  await deliverType(stripe, { since, objectId: dispute.id, type: 'charge.dispute.created' });

  // Staged at created: the ledger is on the dispute, nothing submitted.
  const record = await waitFor(
    () => docData(`paymentDisputes/${dispute.id}`),
    (d) => !!d.evidenceStagedAt,
    30000,
  );
  expect(record.evidenceState).toBe('pending');
  const staged = await stripe.disputes.retrieve(dispute.id);
  expect(staged.status).toBe('needs_response');
  expect(staged.evidence_details.has_evidence).toBe(true);
  expect(staged.evidence_details.submission_count).toBe(0);
  expect(staged.evidence.product_description).toBe('Room rent for shared residential housing.');
  expect(staged.evidence.uncategorized_text).toContain('$800.00');
  const text = JSON.stringify(staged.evidence).toLowerCase();
  for (const word of ['sober', 'recovery', 'treatment', 'drug', 'chore', 'meeting', 'intake']) {
    expect(text).not.toContain(word);
  }
  const beforeSubmit = await smartDisputes(dispute.id);
  // Under prefer_manual, Stripe submits the evidence already added; so a
  // Smart Disputes auto-respond can only submit this staged ledger.
  expect(beforeSubmit.intended_submission_method).toBe('prefer_manual');

  // Due (its evidence window opened 5 days ago): the hourly job submits it.
  expect(record.evidenceWindowStartAt).toBeTruthy();
  await adminDb()
    .doc(`paymentDisputes/${dispute.id}`)
    .update({ evidenceWindowStartAt: new Date(Date.now() - 6 * 86400 * 1000) });
  await runScheduledJob('submitPaymentDisputeEvidence');

  expect((await docData(`paymentDisputes/${dispute.id}`)).evidenceState).toBe('submitted');
  const submitted = await stripe.disputes.retrieve(dispute.id);
  expect(submitted.status).toBe('under_review');
  expect(submitted.evidence_details.submission_count).toBe(1);

  // A second run submits nothing more.
  await runScheduledJob('submitPaymentDisputeEvidence');
  expect((await stripe.disputes.retrieve(dispute.id)).evidence_details.submission_count).toBe(1);

  // For the backstop decision (the PR records these).
  // eslint-disable-next-line no-console
  console.info('smart_disputes', JSON.stringify({ beforeSubmit, afterSubmit: await smartDisputes(dispute.id) }));
});
