import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  updateSponsorshipStatus,
  acceptSponsorshipRequest,
  rejectSponsorshipRequest,
} from '../../../store/slices/sponsorshipSlice';
import {
  SponsorshipRelationship,
  SponsorshipRequest,
  otherPersonName as otherPersonNameOf,
  requestErrorMessage,
} from './mySponsorshipsRules';

/**
 * Accept, decline and end, each behind a confirm alert. `reload` runs after a
 * success. `processingRequest` is the id of the request being answered.
 */
export function useSponsorshipActions(reload: () => void) {
  const dispatch = useAppDispatch();
  const [processingRequest, setProcessingRequest] = useState<string | null>(
    null,
  );

  const handleAcceptRequest = async (request: SponsorshipRequest) => {
    Alert.alert(
      'Accept Sponsorship Request',
      `Are you sure you want to become ${request.sponseeName}'s sponsor?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Accept',
          onPress: async () => {
            setProcessingRequest(request.id);
            try {
              await dispatch(
                acceptSponsorshipRequest({
                  groupId: request.groupId,
                  requestId: request.id,
                }),
              ).unwrap();
              Alert.alert(
                'Success',
                `You are now ${request.sponseeName}'s sponsor!`,
              );
              reload();
            } catch (error: any) {
              const message = requestErrorMessage(
                error,
                'Failed to accept request.',
              );
              Alert.alert('Error', message);
            } finally {
              setProcessingRequest(null);
            }
          },
        },
      ],
    );
  };

  const handleRejectRequest = async (request: SponsorshipRequest) => {
    Alert.alert(
      'Decline Sponsorship Request',
      `Are you sure you want to decline ${request.sponseeName}'s request?`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Decline',
          style: 'destructive',
          onPress: async () => {
            setProcessingRequest(request.id);
            try {
              await dispatch(
                rejectSponsorshipRequest({
                  groupId: request.groupId,
                  requestId: request.id,
                }),
              ).unwrap();
              Alert.alert(
                'Request Declined',
                'The sponsorship request has been declined.',
              );
              reload();
            } catch (error: any) {
              const message = requestErrorMessage(
                error,
                'Failed to decline request.',
              );
              Alert.alert('Error', message);
            } finally {
              setProcessingRequest(null);
            }
          },
        },
      ],
    );
  };

  const handleEndSponsorship = async (
    sponsorship: SponsorshipRelationship,
    isAsSponsor: boolean,
  ) => {
    const otherPersonName = otherPersonNameOf(sponsorship, isAsSponsor);

    Alert.alert(
      'End Sponsorship',
      `Are you sure you want to end your sponsorship with ${otherPersonName}? This cannot be undone.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'End Sponsorship',
          style: 'destructive',
          onPress: async () => {
            try {
              await dispatch(
                updateSponsorshipStatus({
                  groupId: sponsorship.groupId,
                  sponsorshipId: sponsorship.id,
                  status: 'terminated',
                }),
              ).unwrap();
              Alert.alert(
                'Sponsorship Ended',
                `Your sponsorship with ${otherPersonName} has been ended.`,
              );
              reload();
            } catch (error: any) {
              Alert.alert(
                'Error',
                error.message || 'Failed to end sponsorship.',
              );
            }
          },
        },
      ],
    );
  };

  return {
    processingRequest,
    handleAcceptRequest,
    handleRejectRequest,
    handleEndSponsorship,
  };
}
