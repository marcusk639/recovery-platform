/**
 * Runs a scheduled function once in the functions emulator, through the trigger
 * route rentJob.ts uses (a v2 schedule's Pub/Sub message is dropped there).
 */
import { FUNCTIONS_BASE, PROJECT } from './guards';

/** Runs it and returns the emulator's answer: 200 when the run ended, 500 if it threw. */
export async function triggerScheduledJob(name: string): Promise<number> {
  const url = `${new URL(FUNCTIONS_BASE).origin}/functions/projects/${PROJECT}/triggers/us-central1-${name}-0`;
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  return res.status;
}

export async function runScheduledJob(name: string): Promise<void> {
  const status = await triggerScheduledJob(name);
  if (status !== 200) throw new Error(`${name} answered ${status}`);
}
