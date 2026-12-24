import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {format, formatDistanceToNow} from 'date-fns';
import type {ReportEntity} from '../../../store/slices/reportsSlice';
import {
  getContentTypeLabel,
  getReasonLabel,
  initialOf,
} from './reportDetailRules';
import {styles} from './styles';

const DATE_TIME = 'MMM d, yyyy h:mm a';

type ReportProps = {report: ReportEntity};

function DetailRow({label, value}: {label: string; value: string}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

/** Type, reason and when the report was made. */
export function ReportDetailsSection({report}: ReportProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Report Details</Text>

      <DetailRow label="Type" value={getContentTypeLabel(report.contentType)} />

      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>Reason</Text>
        <View style={styles.reasonBadge}>
          <Icon name="alert-circle" size={16} color="#FF9800" />
          <Text style={styles.reasonText}>{getReasonLabel(report.reason)}</Text>
        </View>
      </View>

      <DetailRow label="Reported" value={format(report.createdAt, DATE_TIME)} />

      <DetailRow
        label="Time ago"
        value={formatDistanceToNow(report.createdAt, {addSuffix: true})}
      />
    </View>
  );
}

/** The reported member, with a link to their profile. */
export function ReportedUserSection({
  report,
  onViewProfile,
}: ReportProps & {onViewProfile: () => void}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Reported User</Text>
      <View style={styles.userCard}>
        <View style={styles.userAvatar}>
          <Text style={styles.userAvatarText}>
            {initialOf(report.reportedUserName)}
          </Text>
        </View>
        <View style={styles.userInfo}>
          <Text style={styles.userName}>{report.reportedUserName}</Text>
          <TouchableOpacity onPress={onViewProfile}>
            <Text style={styles.viewProfileLink}>View Profile →</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

/** The member who filed the report. */
export function ReporterSection({report}: ReportProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Reported By</Text>
      <View style={styles.userCard}>
        <View style={[styles.userAvatar, styles.reporterAvatar]}>
          <Text style={styles.userAvatarText}>
            {initialOf(report.reporterName)}
          </Text>
        </View>
        <View style={styles.userInfo}>
          <Text style={styles.userName}>{report.reporterName}</Text>
        </View>
      </View>
    </View>
  );
}

/** The content snapshot and the reporter's notes, each only when present. */
export function ReportedContentSections({report}: ReportProps) {
  return (
    <>
      {report.contentSnapshot && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Reported Content</Text>
          <View style={styles.contentSnapshot}>
            <Text style={styles.contentSnapshotText}>
              "{report.contentSnapshot}"
            </Text>
          </View>
        </View>
      )}

      {report.description && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Reporter's Notes</Text>
          <Text style={styles.descriptionText}>{report.description}</Text>
        </View>
      )}
    </>
  );
}

/**
 * Who reviewed the report and when. The screen renders it only once the
 * report has both a reviewer and a review time.
 */
export function ReviewInfoSection({
  report,
  reviewedAt,
}: ReportProps & {reviewedAt: Date}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Review Information</Text>
      <DetailRow label="Reviewed by" value={report.reviewedByName || 'Admin'} />
      <DetailRow label="Reviewed at" value={format(reviewedAt, DATE_TIME)} />
      {report.adminNotes && (
        <View style={styles.adminNotesDisplay}>
          <Text style={styles.adminNotesLabel}>Admin Notes:</Text>
          <Text style={styles.adminNotesText}>{report.adminNotes}</Text>
        </View>
      )}
    </View>
  );
}
