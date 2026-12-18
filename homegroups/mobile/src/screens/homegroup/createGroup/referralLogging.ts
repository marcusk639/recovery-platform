import {logger} from '../../../utils/logger';

// applyReferralCode refuses a code the user typed with these codes: blank
// (invalid-argument), unknown (not-found), inactive or the user's own
// (failed-precondition), already used by them (already-exists). They are
// expected, but the shared logger does not count failed-precondition as
// expected, so it would record those as Crashlytics non-fatals.
const REFUSAL_CODES = new Set([
  'invalid-argument',
  'not-found',
  'failed-precondition',
  'already-exists',
]);

const isRefusal = (error: unknown): boolean => {
  const code = (error as {code?: unknown} | null | undefined)?.code;
  return (
    typeof code === 'string' &&
    REFUSAL_CODES.has(code.replace(/^functions\//, ''))
  );
};

/** Warns for a refused referral code; anything else is an error. */
export function logReferralError(error: unknown): void {
  if (isRefusal(error)) {
    logger.warn('Applying referral code', error);
    return;
  }
  logger.error('Applying referral code', error);
}
