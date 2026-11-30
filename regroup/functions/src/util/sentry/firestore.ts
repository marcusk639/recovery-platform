/**
 * `firebase-functions/v2/firestore` with the document triggers wrapped for Sentry
 * (./reporting.ts). Define Firestore triggers from this module. The error is
 * rethrown after the report, so a trigger's retry policy is unchanged.
 */
import * as firestore from 'firebase-functions/v2/firestore';
import { wrapTriggerFactory } from './reporting';

export * from 'firebase-functions/v2/firestore';

export const onDocumentCreated: typeof firestore.onDocumentCreated = wrapTriggerFactory(
  'firestore',
  () => firestore.onDocumentCreated,
);
export const onDocumentUpdated: typeof firestore.onDocumentUpdated = wrapTriggerFactory(
  'firestore',
  () => firestore.onDocumentUpdated,
);
export const onDocumentWritten: typeof firestore.onDocumentWritten = wrapTriggerFactory(
  'firestore',
  () => firestore.onDocumentWritten,
);
export const onDocumentDeleted: typeof firestore.onDocumentDeleted = wrapTriggerFactory(
  'firestore',
  () => firestore.onDocumentDeleted,
);
