import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {requestSponsorship} from '../../../store/slices/sponsorshipSlice';
import {
  CrossGroupSponsor,
  requestFailureMessage,
  requestTargetGroupId,
  SponsorListItem,
  SponsorViewMode,
} from './groupSponsorsRules';

type Options = {
  groupId: string;
  viewMode: SponsorViewMode;
  crossGroupSponsors: CrossGroupSponsor[];
  hasActiveSponsor: boolean;
};

/** The Request Sponsorship form: which sponsor, the message, and sending. */
export function useSponsorRequest({
  groupId,
  viewMode,
  crossGroupSponsors,
  hasActiveSponsor,
}: Options) {
  const dispatch = useAppDispatch();
  const [requestModalVisible, setRequestModalVisible] = useState(false);
  const [selectedSponsor, setSelectedSponsor] =
    useState<SponsorListItem | null>(null);
  const [requestMessage, setRequestMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleRequestSponsor = (member: SponsorListItem) => {
    if (hasActiveSponsor) {
      Alert.alert(
        'Already Have a Sponsor',
        'You already have an active sponsor in this group. You must end that relationship before requesting a new sponsor.',
      );
      return;
    }
    setSelectedSponsor(member);
    setRequestMessage('');
    setRequestModalVisible(true);
  };

  const handleSubmitRequest = async () => {
    if (!selectedSponsor || !requestMessage.trim()) {
      Alert.alert(
        'Message Required',
        'Please include a message with your request.',
      );
      return;
    }

    // When in cross-group mode, sponsor the request to their actual group
    const targetGroupId = requestTargetGroupId(
      viewMode,
      selectedSponsor,
      crossGroupSponsors,
      groupId,
    );

    setSubmitting(true);
    try {
      await dispatch(
        requestSponsorship({
          groupId: targetGroupId,
          sponsorId: selectedSponsor.id,
          message: requestMessage.trim(),
        }),
      ).unwrap();

      setRequestModalVisible(false);
      Alert.alert(
        'Request Sent',
        `Your sponsorship request has been sent to ${selectedSponsor.name}. They will be notified and can accept or decline your request.`,
      );
    } catch (error) {
      Alert.alert('Request Failed', requestFailureMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const closeRequestModal = () => setRequestModalVisible(false);

  return {
    requestModalVisible,
    selectedSponsor,
    requestMessage,
    setRequestMessage,
    submitting,
    handleRequestSponsor,
    handleSubmitRequest,
    closeRequestModal,
  };
}
