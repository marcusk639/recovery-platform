import {useEffect, useRef, useState} from 'react';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import type {AnnualPrice} from './groupOverviewRules';

// Mirrors the getGroupSubscriptionPrice callable's contract
// (functions/src/callable/getGroupSubscriptionPrice.ts).
const isAnnualPrice = (data: unknown): data is AnnualPrice => {
  const price = data as Partial<AnnualPrice & {interval: string}> | null;
  return (
    Number.isInteger(price?.unitAmount) &&
    (price?.unitAmount as number) > 0 &&
    typeof price?.currency === 'string' &&
    price?.interval === 'year'
  );
};

/**
 * The full annual group price (the group product's default price), fetched
 * once `enabled` turns true. `price` is null while loading or if it could not
 * be loaded; callers then show no amount rather than a possibly wrong one.
 * After a failure, the next time `enabled` turns true fetches again.
 */
export function useGroupSubscriptionPrice(enabled: boolean) {
  const [price, setPrice] = useState<AnnualPrice | null>(null);
  const [settled, setSettled] = useState(false);
  const requested = useRef(false);
  const mounted = useRef(true);

  // Set on mount, not only at init: StrictMode mounts, unmounts and remounts.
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
    httpsCallable(
      getFunctions(),
      'getGroupSubscriptionPrice',
    )({})
      .then(response => {
        if (isAnnualPrice(response.data)) {
          if (mounted.current) {
            setPrice(response.data);
          }
        } else {
          logger.warn('Group subscription price has an unexpected shape');
        }
      })
      .catch((error: unknown) => {
        // Expected when offline.
        requested.current = false;
        logger.warn('Loading group subscription price', error);
      })
      .finally(() => {
        if (mounted.current) {
          setSettled(true);
        }
      });
  }, [enabled]);

  return {price, loading: enabled && !settled && price === null};
}
