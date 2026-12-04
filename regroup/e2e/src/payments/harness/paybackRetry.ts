/**
 * Runs refundPaybackRetry, the hourly job that pays owed refund paybacks, in
 * the functions emulator through its trigger route (as harness/rentJob.ts does
 * for rentCharges: the emulator's Pub/Sub route drops a v2 schedule's message).
 */
import { FUNCTIONS_BASE, PROJECT } from './guards';

const triggerUrl = `${new URL(FUNCTIONS_BASE).origin}/functions/projects/${PROJECT}/triggers/us-central1-refundPaybackRetry-0`;

export async function runPaybackRetry(): Promise<void> {
  const res = await fetch(triggerUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  if (res.status !== 200) throw new Error(`refundPaybackRetry answered ${res.status}`);
}
