/**
 * @format
 */

// Must be first: the v7 JS stack navigator's gestures need it.
import 'react-native-gesture-handler';
// Hermes (the only engine from RN 0.88) provides TextEncoder/TextDecoder, which
// react-native-qrcode-svg needs for the meeting QR screen; the JSC-era
// text-encoding polyfill is gone. Check the QR screen on device (plan Task 12).
import {AppRegistry} from 'react-native';
import {
  getMessaging,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import App from './App';
import {name as appName} from './app.json';
import {logger} from './src/utils/logger';

// Set up background message handler (must be done outside of React component lifecycle)
setBackgroundMessageHandler(getMessaging(), async remoteMessage => {
  logger.debug('Background notification received');
  // Background notifications are handled automatically by FCM
  // This handler is for any additional background processing if needed
});

logger.debug('AppRegistry', AppRegistry);
AppRegistry.registerComponent(appName, () => App);
