import React, {useEffect} from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {GroupStackParamList} from '../../types/navigation';
import {useAppDispatch, useAppSelector} from '../../store';
import {
  fetchReportById,
  selectReportById,
  selectReportsStatus,
} from '../../store/slices/reportsSlice';
import {StatusBanner} from './reportDetail/StatusBanner';
import {
  ReportDetailsSection,
  ReportedContentSections,
  ReportedUserSection,
  ReporterSection,
  ReviewInfoSection,
} from './reportDetail/ReportSections';
import {ModerationActions} from './reportDetail/ModerationActions';
import {BanDurationModal} from './reportDetail/BanDurationModal';
import {useReportModeration} from './reportDetail/useReportModeration';
import {styles} from './reportDetail/styles';

type ReportDetailScreenRouteProp = RouteProp<
  GroupStackParamList,
  'ReportDetail'
>;
type ReportDetailScreenNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'ReportDetail'
>;

const ReportDetailScreen: React.FC = () => {
  const route = useRoute<ReportDetailScreenRouteProp>();
  const navigation = useNavigation<ReportDetailScreenNavigationProp>();
  const {reportId, groupId} = route.params;
  const dispatch = useAppDispatch();

  const report = useAppSelector(state => selectReportById(state, reportId));
  const status = useAppSelector(selectReportsStatus);

  useEffect(() => {
    if (!report) {
      dispatch(fetchReportById(reportId));
    }
  }, [dispatch, reportId, report]);

  const moderation = useReportModeration(report, groupId, () =>
    navigation.goBack(),
  );

  if (status === 'loading' && !report) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Loading report...</Text>
      </SafeAreaView>
    );
  }

  if (!report) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.errorContainer}>
        <Icon name="alert-circle" size={48} color="#F44336" />
        <Text style={styles.errorText}>Report not found</Text>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}>
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const isPending = report.status === 'pending';

  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
      <ScrollView style={styles.scrollView}>
        <StatusBanner status={report.status} action={report.action} />
        <ReportDetailsSection report={report} />
        <ReportedUserSection
          report={report}
          onViewProfile={() =>
            navigation.navigate('GroupMemberDetails', {
              groupId,
              memberId: report.reportedUserId,
            })
          }
        />
        <ReporterSection report={report} />
        <ReportedContentSections report={report} />

        {report.reviewedBy && report.reviewedAt && (
          <ReviewInfoSection report={report} reviewedAt={report.reviewedAt} />
        )}

        {/* Admin Notes Input (for pending reports) */}
        {isPending && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Admin Notes</Text>
            <TextInput
              style={styles.notesInput}
              placeholder="Add notes about your decision (optional)..."
              placeholderTextColor="#999"
              multiline
              numberOfLines={3}
              value={moderation.adminNotes}
              onChangeText={moderation.setAdminNotes}
              textAlignVertical="top"
            />
          </View>
        )}

        {/* Spacer for action buttons */}
        <View style={styles.actionsSpacer} />
      </ScrollView>

      {isPending && (
        <ModerationActions
          canRemoveContent={report.contentType !== 'user'}
          disabled={moderation.processing}
          onDismiss={moderation.handleDismiss}
          onWarn={moderation.handleWarn}
          onRemove={moderation.handleRemoveContent}
          onBan={moderation.openBanModal}
        />
      )}

      {moderation.processing && (
        <View style={styles.processingOverlay}>
          <ActivityIndicator size="large" color="#fff" />
          <Text style={styles.processingText}>Processing...</Text>
        </View>
      )}

      <BanDurationModal
        visible={moderation.banModalVisible}
        userName={report?.reportedUserName}
        selectedDays={moderation.selectedBanDuration}
        onSelectDays={moderation.setSelectedBanDuration}
        processing={moderation.processing}
        onCancel={moderation.closeBanModal}
        onConfirm={moderation.handleBanUser}
      />
    </SafeAreaView>
  );
};

export default ReportDetailScreen;
