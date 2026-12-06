import * as path from 'path';
import type { EnvName } from '../launchConfig';

export const REGROUP_DIR = path.resolve(__dirname, '..', '..', '..');
export const RUNBOOK = 'regroup/docs/operations/launch-manual-tasks.md';

export type ProjectSpec = {
  id: string;
  envName: EnvName;
  /** The web domain, as in regroup/app-links.json. */
  domain: string;
  /** Default Storage bucket names the web config may use (web/src/environments). */
  storageBuckets: readonly string[];
  production: boolean;
};

export const PROJECTS: Readonly<Record<string, ProjectSpec>> = {
  'phoenix-cleanhouse': {
    id: 'phoenix-cleanhouse',
    envName: 'production',
    domain: 'regroup-app.com',
    storageBuckets: ['phoenix-cleanhouse.appspot.com'],
    production: true,
  },
  'regroup-e2e': {
    id: 'regroup-e2e',
    envName: 'e2e-staging',
    domain: 'regroup-e2e.web.app',
    storageBuckets: ['regroup-e2e.appspot.com', 'regroup-e2e.firebasestorage.app'],
    production: false,
  },
};

export const REGION = 'us-central1';

/** Live Stripe account (verifyLiveStripe.ts EXPECTED_ACCOUNT). */
export const LIVE_STRIPE_ACCOUNT = 'acct_1GfryQKsstp3aqoP';

/** Phase 4 (M4) alert policy ids in the runbook. */
export const ALERT_POLICIES: readonly { id: string; what: string }[] = [
  { id: '4570296912032030969', what: 'refund payback overdue' },
  { id: '9794883212951122601', what: 'abandonedCheckoutSweep failed' },
  { id: '11644051181834212489', what: 'refundPaybackRetry failed' },
  { id: '8432691689473442550', what: 'money-path errors' },
  { id: '8432691689473442435', what: 'email send failed' },
  { id: '7517917921654081803', what: 'rentCharges not running' },
];

/** Representative functions whose runtime env must carry the production config (check 7). */
export const ENV_SAMPLE_FUNCTIONS = [
  'createOperatorSubscription',
  'stripeEvents',
  'connectStripeAccount',
] as const;

export const TTL_FIELDS: readonly { collection: string; field: string }[] = [
  { collection: 'rateLimits', field: 'expireAt' },
  { collection: 'connectRefreshTokens', field: 'expireAt' },
];

/** LEGACY_PRICE_IDS of functions/src/scripts/cancelLegacySubscriptions.ts (a test keeps them equal). */
export const LEGACY_PRICE_IDS = ['plan_HFkfwM5lQx6oud', 'plan_HFkh7QvRnNjMy8'];
