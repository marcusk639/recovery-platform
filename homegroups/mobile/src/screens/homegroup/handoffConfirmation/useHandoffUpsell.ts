import {useState} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';
import {
  shouldShowUpsell,
  UPSELL_DISMISSED_KEY,
} from './handoffConfirmationRules';

export type HandoffConfirmationNavigation = StackNavigationProp<
  GroupStackParamList,
  'HandoffConfirmation'
>;

type Options = {
  group: {isClaimed?: boolean} | undefined;
  groupId: string;
  groupName: string;
  navigation: HandoffConfirmationNavigation;
  /** Leaves the screen for the group's treasury. */
  returnToTreasury: () => void;
};

/**
 * The subscription upsell offered after a completed handoff in an unclaimed
 * group, snoozed for 7 days by "Maybe Later".
 */
export function useHandoffUpsell({
  group,
  groupId,
  groupName,
  navigation,
  returnToTreasury,
}: Options) {
  const [showUpsell, setShowUpsell] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState(false);

  /** After a completed handoff: show the upsell, or return to the treasury. */
  const offerUpsellOrReturn = async () => {
    if (!group?.isClaimed) {
      const dismissedAt = await AsyncStorage.getItem(UPSELL_DISMISSED_KEY);
      const shouldShow = shouldShowUpsell(dismissedAt, Date.now());
      if (shouldShow) {
        setPendingNavigation(true);
        setShowUpsell(true);
        return;
      }
    }
    returnToTreasury();
  };

  const startTrial = () => {
    setShowUpsell(false);
    navigation.navigate('SubscriptionUpgrade', {
      groupId,
      groupName,
    });
  };

  const dismissUpsell = async () => {
    await AsyncStorage.setItem(UPSELL_DISMISSED_KEY, String(Date.now()));
    setShowUpsell(false);
    if (pendingNavigation) {
      returnToTreasury();
    }
  };

  return {showUpsell, offerUpsellOrReturn, startTrial, dismissUpsell};
}
