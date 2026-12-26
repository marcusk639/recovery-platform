import {useState} from 'react';
import {Alert} from 'react-native';

import {TreasuryModel} from '../../../models/TreasuryModel';
import {TreasuryReportService} from '../../../services/reports/TreasuryReportService';
import {logError} from '../../../utils/crashlytics';
import type {ReportData} from './useTreasuryReport';
import {errorMessage, isShareDismissal, toError} from './treasuryReportRules';

type ReportUser = {uid: string; displayName: string | null} | null;

/** Save Report, Share Text and Share as PDF, with their busy flags. */
export function useReportActions(
  report: ReportData | null,
  groupName: string,
  currentUser: ReportUser,
) {
  const [isSaving, setIsSaving] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const handleSaveReport = async () => {
    if (!report) return;

    setIsSaving(true);
    try {
      await TreasuryModel.saveReport({
        ...report,
        createdBy: currentUser?.uid || '',
      });
      Alert.alert('Success', 'Report saved successfully');
    } catch (error: unknown) {
      logError(toError(error), 'TreasuryReport.saveReport');
      Alert.alert('Error', errorMessage(error, 'Failed to save report'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleShareText = async () => {
    if (!report) return;

    setIsSharing(true);
    try {
      await TreasuryReportService.shareAsText(report, groupName);
    } catch (error: unknown) {
      logError(toError(error), 'TreasuryReport.shareReport');
      const message = errorMessage(error, 'Failed to share report');
      // Don't show error for user cancellation
      if (!isShareDismissal(message)) {
        Alert.alert('Error', message);
      }
    }
    // Always reset loading state after share completes or is dismissed
    setIsSharing(false);
  };

  const handleSharePDF = async () => {
    if (!report) return;

    setIsSharing(true);
    try {
      await TreasuryReportService.shareAsPDF(
        report,
        groupName,
        currentUser?.displayName || undefined,
      );
    } catch (error: unknown) {
      logError(toError(error), 'TreasuryReport.sharePDF');
      const message = errorMessage(error, 'Failed to generate PDF');
      // Don't show error for user cancellation
      if (!isShareDismissal(message)) {
        Alert.alert('Error', message);
      }
    }
    // Always reset loading state after share completes or is dismissed
    setIsSharing(false);
  };

  return {
    isSaving,
    isSharing,
    handleSaveReport,
    handleShareText,
    handleSharePDF,
  };
}
