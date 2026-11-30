/**
 * `firebase-functions/v2/scheduler` with onSchedule wrapped for Sentry
 * (./reporting.ts). Define scheduled functions from this module.
 */
import * as scheduler from 'firebase-functions/v2/scheduler';
import { wrapTriggerFactory } from './reporting';

export * from 'firebase-functions/v2/scheduler';

export const onSchedule: typeof scheduler.onSchedule = wrapTriggerFactory(
  'scheduled',
  () => scheduler.onSchedule,
);
