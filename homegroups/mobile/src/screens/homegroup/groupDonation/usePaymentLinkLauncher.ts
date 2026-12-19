import {Alert, Linking} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {logger} from '../../../utils/logger';
import type {PaymentMethod} from '../groupOverview/groupOverviewRules';
import type {AppLinkKey} from './groupDonationRules';
import {
  paymentAppUrl,
  paymentWebUrl,
  zelleInstructions,
} from './groupDonationRules';
import type {ExternalDonationConfirmation} from './useExternalDonationConfirmation';

type Options = {
  groupName: string;
  amount: number;
  confirmation: ExternalDonationConfirmation;
  markPaymentAppOpened: (opened: boolean) => void;
};

async function copyToClipboard(text: string) {
  try {
    Clipboard.setString(text);
    Alert.alert('Copied!', 'Payment info copied to clipboard');
  } catch (err: unknown) {
    logger.error('Copying payment info', err);
  }
}

/** Zelle has no deep link: show instructions, then ask for confirmation. */
function showZelleInstructions(
  handle: string,
  {amount, groupName, confirmation}: Options,
) {
  Alert.alert('Send via Zelle', zelleInstructions(amount, handle, groupName), [
    {text: 'Copy Info', onPress: () => copyToClipboard(handle)},
    {
      text: 'I Sent It',
      onPress: () => {
        confirmation.show();
      },
    },
    {text: 'Cancel', style: 'cancel'},
  ]);
}

/** Opens the payment app, or its web page when the app can't be opened. */
async function openPaymentApp(
  key: AppLinkKey,
  handle: string,
  {amount, groupName, markPaymentAppOpened}: Options,
) {
  const webUrl = () => paymentWebUrl(key, handle, amount);
  try {
    const url = paymentAppUrl(key, handle, amount, groupName);
    const canOpen = await Linking.canOpenURL(url);
    markPaymentAppOpened(true);
    await Linking.openURL(canOpen ? url : webUrl());
  } catch (err: unknown) {
    logger.error('Opening a payment link', err);
    // A failure here is not caught: the press rejects.
    markPaymentAppOpened(true);
    await Linking.openURL(webUrl());
  }
}

/** Handles a press on a payment-link button. */
export function usePaymentLinkLauncher(options: Options) {
  return async (method: PaymentMethod, handle: string | undefined) => {
    if (!handle) {
      return;
    }
    options.confirmation.prepare(method.label, options.amount.toString());
    if (method.key === 'zelle') {
      showZelleInstructions(handle, options);
      return;
    }
    await openPaymentApp(method.key, handle, options);
  };
}
