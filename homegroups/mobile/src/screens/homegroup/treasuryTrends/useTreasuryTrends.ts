/**
 * TreasuryTrendsScreen state: the getTreasuryTrends load, the granularity and
 * period controls, and the CSV export.
 */
import {useState, useEffect} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {
  collection,
  getDocs,
  getFirestore,
  orderBy,
  query,
  where,
} from '@react-native-firebase/firestore';
import {
  TreasuryExportService,
  TransactionExportDocument,
} from '../../../services/reports/TreasuryExportService';
import {
  exportPeriodLabel,
  exportRangeStart,
  GranularityType,
  nextPeriods,
  PieToggle,
  TreasuryTrendsResult,
} from './treasuryTrendsRules';

export function useTreasuryTrends(groupId: string, groupName: string) {
  const [granularity, setGranularity] = useState<GranularityType>('monthly');
  const [periods, setPeriods] = useState(6);
  const [data, setData] = useState<TreasuryTrendsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [pieToggle, setPieToggle] = useState<PieToggle>('expense');

  const loadData = async (gran: GranularityType, numPeriods: number) => {
    setLoading(true);
    try {
      const callable = httpsCallable(getFunctions(), 'getTreasuryTrends');
      const result = await callable({
        groupId,
        granularity: gran,
        periods: numPeriods,
      });
      setData(result.data as TreasuryTrendsResult);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to load treasury trends.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(granularity, periods);
    // Loads once on mount; the controls reload through their handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGranularityChange = (gran: GranularityType) => {
    setGranularity(gran);
    loadData(gran, periods);
  };

  const handlePeriodsChange = (delta: number) => {
    const newPeriods = nextPeriods(periods, delta);
    if (newPeriods !== periods) {
      setPeriods(newPeriods);
      loadData(granularity, newPeriods);
    }
  };

  const handleExport = async () => {
    if (!data) return;
    setExporting(true);
    try {
      // Compute rangeStart based on current data, accounting for granularity
      const rangeStart = exportRangeStart(granularity, periods);

      const txSnap = await getDocs(
        query(
          collection(getFirestore(), 'transactions'),
          where('groupId', '==', groupId),
          where('createdAt', '>=', rangeStart),
          orderBy('createdAt', 'asc'),
        ),
      );

      const transactions: TransactionExportDocument[] = txSnap.docs.map(d => ({
        id: d.id,
        ...d.data(),
      })) as TransactionExportDocument[];

      const periodLabel = exportPeriodLabel(granularity, periods);
      await TreasuryExportService.exportAndShare(
        transactions,
        groupName,
        periodLabel,
      );
    } catch (err: any) {
      Alert.alert(
        'Export Error',
        err.message || 'Failed to export transactions.',
      );
    } finally {
      setExporting(false);
    }
  };

  return {
    granularity,
    periods,
    data,
    loading,
    exporting,
    pieToggle,
    setPieToggle,
    handleGranularityChange,
    handlePeriodsChange,
    handleExport,
  };
}
