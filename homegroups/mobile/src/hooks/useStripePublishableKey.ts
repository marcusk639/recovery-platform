import {useEffect, useRef, useState} from 'react';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../utils/logger';

// Mirrors the getStripePublishableKey callable's contract
// (functions/src/callable/getStripePublishableKey.ts).
const isPublishableKey = (data: unknown): data is {publishableKey: string} => {
  const key = (data as {publishableKey?: unknown} | null)?.publishableKey;
  return typeof key === 'string' && /^pk_(live|test)_/.test(key);
};

// Waits before each retry after a failed fetch; the last one repeats.
const RETRY_DELAYS_MS = [2_000, 10_000, 30_000, 60_000];

/**
 * The Stripe publishable key for this backend, fetched from the server so the
 * app always pays through the same account and mode as the functions it calls
 * (production, staging or the emulator). '' until it loads; StripeProvider
 * initialises once it is set. A failed fetch retries on its own with backoff
 * while `enabled`, and right away when `enabled` turns true again (e.g. back
 * online).
 */
export function useStripePublishableKey(enabled: boolean): string {
  const [publishableKey, setPublishableKey] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const requested = useRef(false);
  const failures = useRef(0);
  const mounted = useRef(true);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (retryTimer.current) {
        clearTimeout(retryTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!enabled || requested.current) {
      return;
    }
    requested.current = true;
    const retryLater = () => {
      requested.current = false;
      const delay =
        RETRY_DELAYS_MS[Math.min(failures.current, RETRY_DELAYS_MS.length - 1)];
      failures.current += 1;
      if (mounted.current) {
        retryTimer.current = setTimeout(() => setRetryTick(t => t + 1), delay);
      }
    };
    httpsCallable(
      getFunctions(),
      'getStripePublishableKey',
    )({})
      .then(response => {
        if (!isPublishableKey(response.data)) {
          logger.warn('Stripe publishable key has an unexpected shape');
          retryLater();
          return;
        }
        if (mounted.current) {
          setPublishableKey(response.data.publishableKey);
        }
      })
      .catch((error: unknown) => {
        // Expected when offline; payments stay unavailable until it loads.
        logger.warn('Loading the Stripe publishable key', error);
        retryLater();
      });
  }, [enabled, retryTick]);

  return publishableKey;
}
