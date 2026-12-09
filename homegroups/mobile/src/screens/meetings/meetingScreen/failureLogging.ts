import {logger} from '../../../utils/logger';

// Geolocation codes 1 (permission denied), 2 (position unavailable) and
// 3 (timeout) are normal device conditions. The shared logger only knows
// string codes, so it would record these as Crashlytics non-fatals.
const EXPECTED_FIX_CODES = new Set([1, 2, 3]);

export function logFixError(error: unknown): void {
  const code = (error as {code?: unknown} | null | undefined)?.code;
  if (typeof code === 'number' && EXPECTED_FIX_CODES.has(code)) {
    logger.warn('Getting the device location', error);
    return;
  }
  logger.error('Getting the device location', error);
}

/**
 * fetchGroupById rejects with its rejectWithValue string ("Group not found",
 * an offline or unavailable message), which has lost any error code, so the
 * logger cannot tell it from a bug. The thunk already handled it: warn.
 * Anything else (including a skipped, already-fresh fetch) goes to error.
 */
export function logGroupFetchError(error: unknown): void {
  if (typeof error === 'string') {
    logger.warn('Loading the group for a meeting', error);
    return;
  }
  logger.error('Loading the group for a meeting', error);
}
