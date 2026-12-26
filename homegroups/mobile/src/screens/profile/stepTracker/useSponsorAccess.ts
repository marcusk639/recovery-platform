import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {useAppDispatch} from '../../../store';
import {loadStepProgress} from '../../../store/slices/stepWorkSlice';
import type {StepProgressDocument} from '../../../types/schema';

/**
 * The sponsor-sharing switch: follows progress.allowSponsorAccess and
 * changes it through the grantSponsorStepAccess callable.
 */
export function useSponsorAccess(
  progress: StepProgressDocument | null,
  isReadOnly: boolean,
) {
  const dispatch = useAppDispatch();
  const [allowSponsorAccess, setAllowSponsorAccess] = useState(false);
  const [togglingAccess, setTogglingAccess] = useState(false);

  // Sync sponsor access toggle with progress
  useEffect(() => {
    if (progress) {
      setAllowSponsorAccess(progress.allowSponsorAccess);
    }
  }, [progress]);

  const handleToggleSponsorAccess = async (value: boolean) => {
    if (isReadOnly) {
      return;
    }

    // Require a progress document to exist
    if (!progress) {
      Alert.alert(
        'No Step Progress',
        'Start your step work before sharing with a sponsor.',
      );
      return;
    }

    const sponsorId = progress.sponsorId;
    if (!sponsorId && value) {
      Alert.alert(
        'No Sponsor',
        'You must set a sponsor before sharing step progress. Set your sponsor through the sponsorship section.',
      );
      return;
    }

    setTogglingAccess(true);
    try {
      const fn = httpsCallable(getFunctions(), 'grantSponsorStepAccess');
      await fn({sponsorId: sponsorId ?? '', allow: value});
      setAllowSponsorAccess(value);
      // Reload to sync
      dispatch(loadStepProgress(undefined));
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update sponsor access.');
    } finally {
      setTogglingAccess(false);
    }
  };

  return {allowSponsorAccess, togglingAccess, handleToggleSponsorAccess};
}
