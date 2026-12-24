import {Alert, Linking, Platform} from 'react-native';
import {logger} from '../../../utils/logger';
import {smsUrl, telUrl} from './memberDetailRules';

/**
 * Opens `url` if the device can, else alerts `unsupported`. A failed check
 * or open is logged under `logContext` and alerted as `failure`.
 */
function openIfSupported(
  url: string,
  unsupported: string,
  logContext: string,
  failure: string,
) {
  Linking.canOpenURL(url)
    .then(supported => {
      if (supported) {
        return Linking.openURL(url);
      } else {
        Alert.alert('Error', unsupported);
      }
    })
    .catch(err => {
      logger.error(logContext, err);
      Alert.alert('Error', failure);
    });
}

export function callMember(phoneNumber?: string) {
  if (!phoneNumber) return;

  openIfSupported(
    telUrl(phoneNumber),
    'Phone calls are not supported on this device',
    'Error initiating phone call',
    'Could not initiate phone call',
  );
}

export function textMember(phoneNumber?: string) {
  if (!phoneNumber) return;

  openIfSupported(
    smsUrl(phoneNumber, Platform.OS),
    'SMS is not supported on this device',
    'Error opening SMS app',
    'Could not open messaging app',
  );
}
