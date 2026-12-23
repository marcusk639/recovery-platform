// Re-export file — no serve(), no listen().
// Firebase Functions v2 discovers and deploys each exported function.

// Initializes the default Firebase app. The callables call getFirestore() at
// request time and throw without it. This import used to arrive only as a side
// effect of the refreshDirectory export, so removing that export broke every
// callable (index.init.test.ts).
import './lib/firebase';

export * from './callable/users';
export * from './callable/referrals';
export * from './callable/findMeetings';
export * from './callable/identity';
export * from './http/health';
export * from './triggers/onUserWrite';
