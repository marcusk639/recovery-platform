import {useState, useEffect, useCallback, useMemo} from 'react';
import {Alert} from 'react-native';
import {useRoute, RouteProp, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {getAuth} from '@react-native-firebase/auth';
import {startOfMonth, endOfMonth, subMonths, addMonths} from 'date-fns';

import {GroupStackParamList} from '../../../types/navigation';
import {FinancialReport} from '../../../types/domain/treasury';
import {TreasuryModel} from '../../../models/TreasuryModel';
import {useAppSelector} from '../../../store';
import {selectGroupById} from '../../../store/slices/groupsSlice';
import {selectIsTreasurerForGroup} from '../../../store/slices/servicePositionsSlice';
import {useTrialStatus} from '../../../hooks/useTrialStatus';
import {logError} from '../../../utils/crashlytics';
import {
  canAccessTreasury as hasTreasuryAccess,
  errorMessage,
  isSubscriptionActive as subscriptionIsActive,
  toError,
} from './treasuryReportRules';

type TreasuryReportScreenRouteProp = RouteProp<
  GroupStackParamList,
  'TreasuryReport'
>;

type TreasuryReportScreenNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'TreasuryReport'
>;

export type ReportData = Omit<
  FinancialReport,
  'id' | 'createdBy' | 'createdAt'
>;

/**
 * The report for the selected month: access and subscription gates, loading
 * a saved report (route savedReportId) or generating a fresh one, and month
 * navigation.
 */
export function useTreasuryReport() {
  const route = useRoute<TreasuryReportScreenRouteProp>();
  const navigation = useNavigation<TreasuryReportScreenNavigationProp>();
  const {groupId, groupName, savedReportId} = route.params;
  const currentUser = getAuth().currentUser;

  const [selectedDate, setSelectedDate] = useState(new Date());
  const [isGenerating, setIsGenerating] = useState(false);
  const [report, setReport] = useState<ReportData | null>(null);
  const [viewingSavedReport, setViewingSavedReport] =
    useState<FinancialReport | null>(null);

  const group = useAppSelector(state => selectGroupById(state, groupId));
  const isTreasurerFromPosition = useAppSelector(state =>
    selectIsTreasurerForGroup(state, groupId, currentUser?.uid || ''),
  );
  const canAccessTreasury = hasTreasuryAccess(
    group,
    currentUser?.uid || '',
    isTreasurerFromPosition,
  );

  const trialStatus = useTrialStatus(groupId);
  const isSubscriptionActive = subscriptionIsActive(trialStatus);

  // Memoize date boundaries — date-fns returns a new object every call,
  // which would cause generateReport's useCallback to get a new reference
  // every render, triggering an infinite effect loop.
  const startDate = useMemo(() => startOfMonth(selectedDate), [selectedDate]);
  const endDate = useMemo(() => endOfMonth(selectedDate), [selectedDate]);

  const generateReport = useCallback(async () => {
    if (!canAccessTreasury) {
      Alert.alert('Error', 'You do not have permission to generate reports');
      return;
    }

    if (!isSubscriptionActive) {
      navigation.navigate('SubscriptionUpgrade', {groupId, groupName});
      return;
    }

    setIsGenerating(true);
    try {
      const reportData = await TreasuryModel.generateReport(
        groupId,
        startDate,
        endDate,
      );
      setReport(reportData);
    } catch (error: unknown) {
      logError(toError(error), 'TreasuryReport.generateReport');
      Alert.alert(
        'Error',
        errorMessage(error, 'Failed to generate report. Please try again.'),
      );
    } finally {
      setIsGenerating(false);
    }
  }, [
    groupId,
    groupName,
    startDate,
    endDate,
    canAccessTreasury,
    isSubscriptionActive,
    navigation,
  ]);

  // Load saved report or generate fresh report on initial load
  useEffect(() => {
    const loadInitialReport = async () => {
      if (!isSubscriptionActive) {
        navigation.navigate('SubscriptionUpgrade', {groupId, groupName});
        return;
      }
      if (savedReportId) {
        setIsGenerating(true);
        try {
          const savedReports = await TreasuryModel.getSavedReports(groupId);
          const savedReport = savedReports.find(r => r.id === savedReportId);
          if (savedReport) {
            setViewingSavedReport(savedReport);
            setReport(savedReport);
            setSelectedDate(savedReport.startDate);
          } else {
            Alert.alert('Error', 'Saved report not found');
            generateReport();
          }
        } catch (error) {
          logError(toError(error), 'TreasuryReport.loadSavedReport');
          Alert.alert('Error', 'Failed to load saved report');
          generateReport();
        }
        setIsGenerating(false);
      } else {
        generateReport();
      }
    };
    loadInitialReport();
  }, [
    savedReportId,
    isSubscriptionActive,
    groupId,
    groupName,
    navigation,
    generateReport,
  ]);

  const goToPreviousMonth = () => {
    const newDate = subMonths(selectedDate, 1);
    setSelectedDate(newDate);
    setReport(null);
    setViewingSavedReport(null);
  };

  const goToNextMonth = () => {
    const now = new Date();
    const newDate = addMonths(selectedDate, 1);
    if (newDate <= now) {
      setSelectedDate(newDate);
      setReport(null);
      setViewingSavedReport(null);
    }
  };

  // Clear saved report view and generate fresh
  const handleGenerateFresh = () => {
    setViewingSavedReport(null);
    setReport(null);
    generateReport();
  };

  return {
    groupName,
    currentUser,
    canAccessTreasury,
    selectedDate,
    isGenerating,
    report,
    viewingSavedReport,
    generateReport,
    goToPreviousMonth,
    goToNextMonth,
    handleGenerateFresh,
  };
}
