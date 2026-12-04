/**
 * submitPaymentDisputeEvidence (hourly at :40 UTC): stages and submits the
 * evidence for rent disputes Regroup answers (disputes/evidenceSubmit.ts).
 * Submits 72 hours before a dispute's deadline, or 5 days after it was
 * recorded, whichever is first; Stripe gives 7 to 21 days to respond.
 */
import { logger } from 'firebase-functions';
import { onSchedule } from '../util/sentry/scheduler';
import { STRIPE_SECRET_KEY } from '../config';
import { createStripeClient } from '../util/stripe';
import { submitDueDisputeEvidence } from '../disputes/evidenceSubmit';
import { bucketStorage } from '../disputes/bucketStorage';
import * as admin from 'firebase-admin';

export const submitPaymentDisputeEvidence = onSchedule(
  { schedule: '40 * * * *', timeZone: 'UTC', timeoutSeconds: 300, secrets: [STRIPE_SECRET_KEY] },
  async () => {
    const result = await submitDueDisputeEvidence({
      db: admin.firestore(),
      stripe: createStripeClient(),
      storage: bucketStorage(),
    });
    logger.info('dispute_evidence.run', { ...result });
    // The others were still handled; failing the run makes it visible. Each
    // failed dispute stays pending for the next run.
    if (result.failed > 0) throw new Error('dispute_evidence.failed');
  },
);
