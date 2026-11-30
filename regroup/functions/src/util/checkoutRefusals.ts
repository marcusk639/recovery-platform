/** Why createOperatorSubscription or Reactivate refused to start a subscription (util/checkoutGuard.ts). */
export type CheckoutRefusal =
  | 'plan-exists'
  | 'plan-ended'
  | 'not-operator-account'
  | 'no-account'
  | 'checkout-in-progress'
  | 'unrecorded-subscription';

export const CHECKOUT_REFUSAL_MESSAGES: Record<CheckoutRefusal, string> = {
  'plan-exists': 'You already have a plan. Manage it from your account page.',
  'plan-ended': 'Your plan ended. Reactivate it from your account page.',
  'not-operator-account':
    "This account belongs to a resident or house staff member, so it can't hold an operator plan. To run your own house, sign up with a different email address.",
  'no-account': 'We could not find your account. Please sign in again, or contact support.',
  'checkout-in-progress':
    'A checkout for this account is already in progress. Wait a minute, then check your account page before trying again.',
  'unrecorded-subscription':
    "We found a subscription for this account that isn't set up yet. Please contact support before trying again, so you aren't billed twice.",
};
