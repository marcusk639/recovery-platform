import {useEffect, useRef, useState} from 'react';
import functions from '@react-native-firebase/functions';
import {logger} from '../utils/logger';

// Mirrors the getStripePublishableKey callable's contract
// (functions/src/callable/getStripePublishableKey.ts).
const isPublishableKey = (data: unknown): data is {publishableKey: string} => {
  const key = (data as {publishableKey?: unknown} | null)?.publishableKey;
  return typeof key === 'string' && /^pk_(live|test)_/.test(key);
};

/**
 * The Stripe publishable key for this backend, fetched from the server so the
 * app always pays through the same account and mode as the functions it calls
 * (production, staging or the emulator). '' until it loads; StripeProvider
 * initialises once it is set. After a failure, the next time `enabled` turns
 * true (e.g. back online) fetches again.
 */
export function useStripePublishableKey(enabled: boolean): string {
  const [publishableKey, setPublishableKey] = useState('');
  const requested = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled || requested.current) {
      return;
    }
    requested.current = true;
    functions()
      .httpsCallable('getStripePublishableKey')({})
      .then(response => {
        if (!isPublishableKey(response.data)) {
          requested.current = false;
          logger.warn('Stripe publishable key has an unexpected shape');
          return;
        }
        if (mounted.current) {
          setPublishableKey(response.data.publishableKey);
        }
      })
      .catch((error: unknown) => {
        // Expected when offline; payments stay unavailable until it loads.
        requested.current = false;
        logger.warn('Loading the Stripe publishable key', error);
      });
  }, [enabled]);

  return publishableKey;
}
