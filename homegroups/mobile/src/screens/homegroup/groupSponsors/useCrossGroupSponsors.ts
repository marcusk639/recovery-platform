import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {
  CrossGroupSponsor,
  crossGroupSponsorsWithout,
  SponsorViewMode,
} from './groupSponsorsRules';

/**
 * Sponsors from every group the user belongs to, fetched from
 * getCrossGroupSponsors each time the view switches to My Groups.
 */
export function useCrossGroupSponsors(
  viewMode: SponsorViewMode,
  currentUserId: string | undefined,
) {
  const [crossGroupSponsors, setCrossGroupSponsors] = useState<
    CrossGroupSponsor[]
  >([]);
  const [crossGroupLoading, setCrossGroupLoading] = useState(false);

  // ---- Cross-group sponsors fetch ----
  const fetchCrossGroupSponsors = async () => {
    setCrossGroupLoading(true);
    try {
      const callable = httpsCallable(getFunctions(), 'getCrossGroupSponsors');
      const result = await callable({});
      const data = result.data as {sponsors: CrossGroupSponsor[]};
      // Filter out current user just in case
      const filtered = crossGroupSponsorsWithout(
        data.sponsors || [],
        currentUserId,
      );
      setCrossGroupSponsors(filtered);
    } catch (error) {
      Alert.alert(
        'Error',
        (error as {message?: string}).message ||
          'Failed to load sponsors from your groups.',
      );
    } finally {
      setCrossGroupLoading(false);
    }
  };

  useEffect(() => {
    if (viewMode === 'my_groups') {
      fetchCrossGroupSponsors();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  return {crossGroupSponsors, crossGroupLoading};
}
