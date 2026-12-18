import {useCallback} from 'react';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';

type GroupParams = {groupId: string; groupName: string};

/** Routes whose params are exactly the group id and name. */
export type GroupScopedRoute = {
  [K in keyof GroupStackParamList]: GroupStackParamList[K] extends GroupParams
    ? GroupParams extends GroupStackParamList[K]
      ? K
      : never
    : never;
}[keyof GroupStackParamList];

export type GoTo = (
  screen: GroupScopedRoute,
  groupNameOverride?: string,
) => void;

type PremiumGate = {isAdmin: boolean; isPremium: boolean};

export function useGroupOverviewNavigation(
  groupId: string,
  groupName: string,
  gate: PremiumGate,
) {
  const navigation = useNavigation<StackNavigationProp<GroupStackParamList>>();

  const goTo: GoTo = useCallback(
    (screen, groupNameOverride) => {
      const params: GroupParams = {
        groupId,
        groupName: groupNameOverride || groupName,
      };
      (navigation.navigate as (s: GroupScopedRoute, p: GroupParams) => void)(
        screen,
        params,
      );
    },
    [navigation, groupId, groupName],
  );

  // An admin whose trial and subscription have both lapsed is sent to the
  // upgrade screen instead of a premium feature.
  const goToPremium = useCallback(
    (screen: GroupScopedRoute) =>
      goTo(!gate.isPremium && gate.isAdmin ? 'SubscriptionUpgrade' : screen),
    [goTo, gate.isAdmin, gate.isPremium],
  );

  return {navigation, goTo, goToPremium};
}
