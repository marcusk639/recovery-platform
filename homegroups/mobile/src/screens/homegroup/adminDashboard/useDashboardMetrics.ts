import {useState, useCallback, useEffect} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchDashboardMetrics,
  fetchEngagementMetrics,
  selectDashboardMetrics,
  selectDashboardLoading,
  selectDashboardError,
  selectEngagementMetrics,
  selectEngagementLoading,
  clearDashboard,
} from '../../../store/slices/dashboardSlice';
import {loadErrorMessage, type Period} from './adminDashboardRules';

/**
 * The dashboard's store data plus its loads: on mount (and on a new groupId)
 * it clears the dashboard and loads the chosen period's metrics and the
 * engagement data; period changes, Retry and pull-to-refresh reload only
 * the metrics.
 */
export function useDashboardMetrics(groupId: string) {
  const dispatch = useAppDispatch();

  const metrics = useAppSelector(selectDashboardMetrics);
  const loading = useAppSelector(selectDashboardLoading);
  const error = useAppSelector(selectDashboardError);
  const engagementMetrics = useAppSelector(selectEngagementMetrics);
  const engagementLoading = useAppSelector(selectEngagementLoading);

  const [period, setPeriod] = useState<Period>('month');
  const [refreshing, setRefreshing] = useState(false);

  const loadMetrics = useCallback(
    async (selectedPeriod: Period, isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      }
      try {
        await dispatch(
          fetchDashboardMetrics({groupId, period: selectedPeriod}),
        ).unwrap();
      } catch (err: unknown) {
        Alert.alert('Error', loadErrorMessage(err));
      } finally {
        if (isRefresh) {
          setRefreshing(false);
        }
      }
    },
    [groupId, dispatch],
  );

  const loadEngagementMetrics = useCallback(async () => {
    // Engagement metrics are non-critical — silently swallow errors
    try {
      await dispatch(fetchEngagementMetrics({groupId})).unwrap();
    } catch {
      // intentionally ignored
    }
  }, [groupId, dispatch]);

  useEffect(() => {
    dispatch(clearDashboard());
    loadMetrics(period);
    loadEngagementMetrics();
    // Reload only on mount and a new groupId, not on a period change (the
    // period handler loads it), so `period` is deliberately left out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, loadMetrics, loadEngagementMetrics]);

  const handlePeriodChange = (newPeriod: Period) => {
    setPeriod(newPeriod);
    loadMetrics(newPeriod);
  };

  const handleRefresh = () => {
    loadMetrics(period, true);
  };

  return {
    metrics,
    loading,
    error,
    engagementMetrics,
    engagementLoading,
    period,
    refreshing,
    loadMetrics,
    handlePeriodChange,
    handleRefresh,
  };
}
