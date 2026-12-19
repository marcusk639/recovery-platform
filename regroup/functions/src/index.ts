// Must be first: initializes the default Firebase app before any re-export
// transitively loads api/firestore.ts (which calls admin.firestore() at module
// load time). ES import hoisting guarantees this runs before the exports below.
import './init';

// Callable functions — auth
export * from './callable/auth';

// Callable functions — meetings
export * from './callable/meetings';

// Callable functions — payments (rent payments, plus Stripe Connect account
// management: connectStripeAccount, disconnectStripeAccount, getStripeAccountStatus)
export * from './callable/payments';
export * from './callable/resolveFailedPayment';
export * from './callable/refundRentPayment';
export * from './callable/paymentDisputeEvidence';
// What turning rent charging on would charge each resident (managers and above).
export * from './callable/previewRentCharges';

// Callable functions — subscriptions (operator billing, sendConfirmationEmail)
export * from './callable/subscriptions';

// Callable functions — Oxford House management
export * from './callable/oxford';
export * from './callable/oxfordVoteClose';
export * from './callable/documentLinks';

// Callable functions — public tier pricing catalog (no auth — see file
// comment in getTierCatalog.ts for why this callable is deliberately public)
export * from './callable/getTierCatalog';

// Callable functions — homepage newsletter signup (public, rate-limited; OD-11)
export * from './callable/newsletter';
// Public app config: the minimum-version gate (no auth, like getTierCatalog).
export * from './callable/getAppConfig';
// The caller's own tier per house, for the operator portal.
export * from './callable/myHouseTiers';

// Callable functions — Compliance (RG-SPEC-09 court/drug-court export; Phase 5 stub)
export * from './callable/compliance';
// The phone's weekly compliance report, recorded before it is built (2026-12-15)
export * from './callable/weeklyReportExport';

// Callable functions — Analytics (issue #32 v1 — RG-TRACK rent-collection ROI metrics)
export * from './callable/analytics';

// Callable functions — Invitations (server-issued invitation tokens)
export { createInvitation, peekInvitation, redeemInvitation } from './callable/invitations';
export { createHouses } from './callable/houses';
export { finishOperatorSetup } from './callable/finishOperatorSetup';

// HTTP handlers
export * from './http/stripeConnect';
export * from './http/universal';

// Webhooks
// The deployed function name is `stripeEvents`; the module exports it as `stripeWebhook`.
export {
  stripeWebhook as stripeEvents,
  handleStripeConnectWebhook,
} from './webhooks/stripeWebhook';

// Firestore triggers
export * from './triggers/firestore';

// Scheduled functions
export * from './scheduled';

// Account deletion
export { deleteAccount } from './callable/account';
