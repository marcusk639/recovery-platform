import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';
import type {GroupScopedRoute} from '../groupOverview/useGroupOverviewNavigation';

type GroupParams = {groupId: string; groupName: string};
type HandoffRoute = 'HandoffRequest' | 'HandoffConfirmation';

export type TreasuryNavigation = {
  goTo: (screen: GroupScopedRoute) => void;
  addTransaction: () => void;
  openHandoff: (screen: HandoffRoute, handoffId: string) => void;
  initiateHandoff: (positionId: string) => void;
};

/** Every treasury route takes the route's own groupId and groupName. */
export function useTreasuryNavigation(
  groupId: string,
  groupName: string,
  subscriptionActive: boolean,
): TreasuryNavigation {
  const navigation =
    useNavigation<StackNavigationProp<GroupStackParamList, 'GroupTreasury'>>();
  const params: GroupParams = {groupId, groupName};

  const goTo = (screen: GroupScopedRoute) =>
    (navigation.navigate as (s: GroupScopedRoute, p: GroupParams) => void)(
      screen,
      params,
    );

  // A lapsed subscription sends Add Transaction to the upgrade screen.
  const addTransaction = () =>
    goTo(subscriptionActive ? 'AddTransaction' : 'SubscriptionUpgrade');

  const openHandoff = (screen: HandoffRoute, handoffId: string) =>
    navigation.navigate(screen, {groupId, groupName, handoffId});

  const initiateHandoff = (positionId: string) =>
    navigation.navigate('InitiateHandoff', {groupId, groupName, positionId});

  return {goTo, addTransaction, openHandoff, initiateHandoff};
}
