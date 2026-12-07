import {useEffect, useRef, useState} from 'react';
import functions from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import type {AnnualPrice} from './groupOverviewRules';

const isAnnualPrice = (data: unknown): data is AnnualPrice =>
  typeof (data as AnnualPrice)?.unitAmount === 'number' &&
  typeof (data as AnnualPrice)?.currency === 'string';

/**
 * The annual group price checkout will charge, fetched the first time
 * `enabled` turns true. Null while loading or if it could not be loaded;
 * callers then show no amount rather than a possibly wrong one.
 */
export function useGroupSubscriptionPrice(enabled: boolean) {
  const [price, setPrice] = useState<AnnualPrice | null>(null);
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
    functions()
      .httpsCallable('getGroupSubscriptionPrice')({})
      .then(response => {
        if (mounted.current && isAnnualPrice(response.data)) {
          setPrice(response.data);
        }
      })
      .catch((error: unknown) => {
        // Expected when offline; the next open tries again.
        requested.current = false;
        logger.warn('Loading group subscription price', error);
      });
  }, [enabled]);

  return price;
}
