import {useCallback, useEffect, useRef} from 'react';
import {AppState, AppStateStatus} from 'react-native';

const RETURN_PROMPT_DELAY_MS = 500;

/**
 * Calls onReturn shortly after the app comes back to the foreground, if a
 * payment app was opened since the last return. Returns the setter that
 * records whether one was opened.
 */
export function usePaymentAppReturn(onReturn: () => void) {
  const appState = useRef(AppState.currentState);
  const openedPaymentApp = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (nextAppState: AppStateStatus) => {
        if (
          appState.current?.match(/inactive|background/) &&
          nextAppState === 'active' &&
          openedPaymentApp.current
        ) {
          openedPaymentApp.current = false;
          setTimeout(onReturn, RETURN_PROMPT_DELAY_MS);
        }
        appState.current = nextAppState;
      },
    );
    return () => subscription.remove();
  }, [onReturn]);

  return useCallback((opened: boolean) => {
    openedPaymentApp.current = opened;
  }, []);
}
