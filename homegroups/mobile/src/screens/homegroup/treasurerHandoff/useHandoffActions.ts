import {useState} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';

import {logger} from '../../../utils/logger';
import {errorText, handoffMessage} from './treasurerHandoffRules';
import type {Member} from './treasurerHandoffRules';

interface Options {
  groupId: string;
  /** After a successful initiate, to clear the selection and message. */
  onInitiated: () => void;
  goBack: () => void;
}

/**
 * The four handoff actions, each behind a confirm alert, and the shared
 * submitting flag: initiate (treasurer), accept and decline (recipient),
 * cancel (initiator). Every callable gets only the groupId, plus the
 * recipient and optional message for initiate.
 */
export function useHandoffActions({groupId, onInitiated, goBack}: Options) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleInitiateHandoff = async (
    selectedMember: Member | null,
    message: string,
  ) => {
    if (!selectedMember) {
      Alert.alert(
        'Select Member',
        'Please select a member to transfer the role to.',
      );
      return;
    }

    Alert.alert(
      'Confirm Transfer',
      `Are you sure you want to transfer the treasurer role to ${selectedMember.displayName}? They will need to accept the transfer.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Transfer',
          onPress: async () => {
            setIsSubmitting(true);
            try {
              const initiate = httpsCallable(
                getFunctions(),
                'initiateTreasurerHandoff',
              );
              await initiate({
                groupId,
                toUserId: selectedMember.userId,
                message: handoffMessage(message),
              });

              Alert.alert(
                'Transfer Initiated',
                `A transfer request has been sent to ${selectedMember.displayName}. They will need to accept it to complete the transfer.`,
              );
              onInitiated();
            } catch (error: any) {
              logger.error('Error initiating handoff', error);
              Alert.alert(
                'Error',
                errorText(error, 'Failed to initiate transfer.'),
              );
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ],
    );
  };

  const handleAcceptHandoff = async () => {
    Alert.alert(
      'Accept Treasurer Role',
      "By accepting, you will become the treasurer for this group. This responsibility includes managing the group's finances.",
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Accept',
          onPress: async () => {
            setIsSubmitting(true);
            try {
              const complete = httpsCallable(
                getFunctions(),
                'completeTreasurerHandoff',
              );
              await complete({groupId});

              Alert.alert(
                'Success',
                'You are now the treasurer for this group.',
                [{text: 'OK', onPress: () => goBack()}],
              );
            } catch (error: any) {
              logger.error('Error accepting handoff', error);
              Alert.alert('Error', errorText(error, 'Failed to accept transfer.'));
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ],
    );
  };

  /** Decline (recipient) and cancel (initiator) both cancel the handoff. */
  const cancelHandoff = async (
    successTitle: string,
    successBody: string,
    logContext: string,
    fallback: string,
  ) => {
    setIsSubmitting(true);
    try {
      const cancel = httpsCallable(getFunctions(), 'cancelTreasurerHandoff');
      await cancel({groupId});

      Alert.alert(successTitle, successBody);
    } catch (error: any) {
      logger.error(logContext, error);
      Alert.alert('Error', errorText(error, fallback));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeclineHandoff = async () => {
    Alert.alert(
      'Decline Transfer',
      'Are you sure you want to decline the treasurer role?',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Decline',
          style: 'destructive',
          onPress: () =>
            cancelHandoff(
              'Declined',
              'You have declined the treasurer role.',
              'Error declining handoff',
              'Failed to decline transfer.',
            ),
        },
      ],
    );
  };

  const handleCancelHandoff = async () => {
    Alert.alert(
      'Cancel Transfer',
      'Are you sure you want to cancel the transfer request?',
      [
        {text: 'No', style: 'cancel'},
        {
          text: 'Yes, Cancel',
          style: 'destructive',
          onPress: () =>
            cancelHandoff(
              'Cancelled',
              'Transfer request has been cancelled.',
              'Error cancelling handoff',
              'Failed to cancel transfer.',
            ),
        },
      ],
    );
  };

  return {
    isSubmitting,
    handleInitiateHandoff,
    handleAcceptHandoff,
    handleDeclineHandoff,
    handleCancelHandoff,
  };
}
