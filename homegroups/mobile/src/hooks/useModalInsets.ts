import {Platform} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

/**
 * Insets a Modal's own content must add.
 *
 * Android draws every Modal edge-to-edge, under the status and navigation
 * bars, so a modal's header adds `top` and a bottom sheet adds `bottom`. iOS
 * page sheets start below the status bar and its sheets keep their own
 * bottom padding, so iOS gets zeros.
 */
export function useModalInsets(): {top: number; bottom: number} {
  const insets = useSafeAreaInsets();
  return Platform.OS === 'android'
    ? {top: insets.top, bottom: insets.bottom}
    : {top: 0, bottom: 0};
}
