import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  cancelHandoff,
  completeHandoff,
} from '../../../store/slices/treasurerHandoffSlice';
import type {TreasurerHandoff} from '../../../types/domain/treasurer-handoff';
import {completeHandoffMessage} from './handoffConfirmationRules';
import type {HandoffConfirmationNavigation} from './useHandoffUpsell';

type Options = {
  groupId: string;
  groupName: string;
  handoffId: string;
  handoff: TreasurerHandoff | undefined;
  currentStats: {balance: number} | undefined;
  navigation: HandoffConfirmationNavigation;
  /** Runs when OK is pressed on the "Handoff Complete!" alert. */
  onCompleted: () => Promise<void>;
};

/** Complete and Cancel: confirm alerts, thunks, in-flight flags, results. */
export function useHandoffActions({
  groupId,
  groupName,
  handoffId,
  handoff,
  currentStats,
  navigation,
  onCompleted,
}: Options) {
  const dispatch = useAppDispatch();
  const [isCompleting, setIsCompleting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const handleComplete = async () => {
    Alert.alert(
      'Complete Handoff',
      completeHandoffMessage(
        handoff?.newTreasurerName,
        currentStats?.balance || 0,
      ),
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Complete Transfer',
          style: 'destructive',
          onPress: async () => {
            setIsCompleting(true);
            try {
              await dispatch(completeHandoff({groupId, handoffId})).unwrap();
              Alert.alert(
                'Handoff Complete!',
                `${handoff?.newTreasurerName} is now the treasurer for ${groupName}.`,
                [{text: 'OK', onPress: onCompleted}],
              );
            } catch (error: any) {
              Alert.alert(
                'Error',
                error.message || 'Failed to complete handoff',
              );
            } finally {
              setIsCompleting(false);
            }
          },
        },
      ],
    );
  };

  const handleCancel = async () => {
    Alert.alert(
      'Cancel Handoff',
      'Are you sure you want to cancel this handoff? You will remain the treasurer.',
      [
        {text: 'No', style: 'cancel'},
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: async () => {
            setIsCancelling(true);
            try {
              await dispatch(cancelHandoff({groupId, handoffId})).unwrap();
              Alert.alert(
                'Handoff Cancelled',
                'The handoff has been cancelled.',
                [
                  {
                    text: 'OK',
                    onPress: () => navigation.goBack(),
                  },
                ],
              );
            } catch (error: any) {
              Alert.alert('Error', error.message || 'Failed to cancel handoff');
            } finally {
              setIsCancelling(false);
            }
          },
        },
      ],
    );
  };

  return {isCompleting, isCancelling, handleComplete, handleCancel};
}
