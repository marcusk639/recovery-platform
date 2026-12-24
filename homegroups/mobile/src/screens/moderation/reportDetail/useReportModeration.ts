import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {showMessage} from 'react-native-flash-message';
import {useAppDispatch} from '../../../store';
import {
  banUser,
  reviewReport,
  type ReportEntity,
} from '../../../store/slices/reportsSlice';
import type {ReportAction, ReportStatus} from '../../../types/schema';
import {banReason, DEFAULT_BAN_DAYS, notesForSubmit} from './reportDetailRules';

/**
 * The moderation actions on one report: admin notes, the confirm dialogs, the
 * reviewReport and banUser dispatches, the Ban sheet and the processing flag.
 */
export function useReportModeration(
  report: ReportEntity | undefined,
  groupId: string,
  goBack: () => void,
) {
  const dispatch = useAppDispatch();
  const [adminNotes, setAdminNotes] = useState('');
  const [processing, setProcessing] = useState(false);
  const [banModalVisible, setBanModalVisible] = useState(false);
  const [selectedBanDuration, setSelectedBanDuration] = useState<
    number | undefined
  >(DEFAULT_BAN_DAYS);

  useEffect(() => {
    if (report?.adminNotes) {
      setAdminNotes(report.adminNotes);
    }
  }, [report]);

  const handleAction = async (
    newStatus: ReportStatus,
    action: ReportAction,
  ) => {
    if (!report) return;

    setProcessing(true);
    try {
      await dispatch(
        reviewReport({
          reportId: report.id,
          status: newStatus,
          action,
          adminNotes: notesForSubmit(adminNotes),
        }),
      ).unwrap();

      showMessage({
        message: 'Report updated',
        description: `Report has been marked as ${newStatus}`,
        type: 'success',
      });

      goBack();
    } catch (error: any) {
      showMessage({
        message: 'Failed to update report',
        description: error || 'Please try again',
        type: 'danger',
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleDismiss = async () => {
    Alert.alert(
      'Dismiss Report',
      'Are you sure you want to dismiss this report? This action indicates no violation was found.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Dismiss',
          onPress: async () => {
            await handleAction('dismissed', 'none');
          },
        },
      ],
    );
  };

  const handleWarn = async () => {
    Alert.alert(
      'Warn User',
      `Send a warning to ${report?.reportedUserName}? They will be notified that their behavior has been flagged.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Send Warning',
          onPress: async () => {
            await handleAction('actioned', 'warning');
          },
        },
      ],
    );
  };

  const handleRemoveContent = async () => {
    if (report?.contentType === 'user') {
      showMessage({
        message: 'Cannot remove user profile',
        description: 'Use "Ban User" to remove a user from the group',
        type: 'warning',
      });
      return;
    }

    Alert.alert(
      'Remove Content',
      `Remove the reported ${report?.contentType}? This cannot be undone.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await handleAction('actioned', 'content_removed');
          },
        },
      ],
    );
  };

  const handleBanUser = async () => {
    if (!report) return;

    setProcessing(true);
    try {
      await dispatch(
        banUser({
          userId: report.reportedUserId,
          userName: report.reportedUserName,
          groupId,
          reason: banReason(report.reason),
          reportId: report.id,
          durationDays: selectedBanDuration,
        }),
      ).unwrap();

      await dispatch(
        reviewReport({
          reportId: report.id,
          status: 'actioned',
          action: 'user_banned',
          adminNotes: notesForSubmit(adminNotes),
        }),
      ).unwrap();

      showMessage({
        message: 'User banned',
        description: `${report.reportedUserName} has been banned from the group`,
        type: 'success',
      });

      setBanModalVisible(false);
      goBack();
    } catch (error: any) {
      showMessage({
        message: 'Failed to ban user',
        description: error || 'Please try again',
        type: 'danger',
      });
    } finally {
      setProcessing(false);
    }
  };

  return {
    adminNotes,
    setAdminNotes,
    processing,
    banModalVisible,
    openBanModal: () => setBanModalVisible(true),
    closeBanModal: () => setBanModalVisible(false),
    selectedBanDuration,
    setSelectedBanDuration,
    handleDismiss,
    handleWarn,
    handleRemoveContent,
    handleBanUser,
  };
}
