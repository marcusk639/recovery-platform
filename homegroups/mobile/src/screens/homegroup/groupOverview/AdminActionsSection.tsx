import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MaterialDesignIconsIconName} from '@react-native-vector-icons/material-design-icons/static';
import type {HomeGroup} from '../../../types';
import {FEATURE_FLAGS} from '../../../config/featureFlags';
import {DonationsSetup} from './DonationsSetup';
import type {GoTo} from './useGroupOverviewNavigation';
import {shared} from './styles';

type Props = {
  group: HomeGroup;
  groupName: string;
  goTo: GoTo;
  stripeLoading: boolean;
  onOpenStripeGuide: () => void;
};

type ColoredButtonProps = {
  label: string;
  icon: MaterialDesignIconsIconName;
  color: string;
  testID: string;
  onPress: () => void;
};

function ColoredButton({
  label,
  icon,
  color,
  testID,
  onPress,
}: ColoredButtonProps) {
  return (
    <TouchableOpacity
      style={[shared.adminButton, styles.row, {backgroundColor: color}]}
      onPress={onPress}
      testID={testID}>
      <Icon name={icon} size={16} color="#FFFFFF" style={shared.iconGap} />
      <Text style={styles.whiteText}>{label}</Text>
    </TouchableOpacity>
  );
}

export function AdminActionsSection(props: Props) {
  const {group, groupName, goTo, stripeLoading, onOpenStripeGuide} = props;

  return (
    <View style={shared.section} testID="group-admin-actions-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Admin Actions</Text>
      </View>

      <TouchableOpacity
        style={shared.adminButton}
        onPress={() => goTo('GroupEditDetails')}
        testID="group-admin-edit-button">
        <Text style={shared.adminButtonText}>Edit Group Details</Text>
      </TouchableOpacity>

      <ColoredButton
        label="View Dashboard"
        icon="chart-bar"
        color="#1976D2"
        testID="group-admin-dashboard-button"
        onPress={() => goTo('AdminDashboard')}
      />
      <ColoredButton
        label="Referral Program"
        icon="share-variant"
        color="#4CAF50"
        testID="group-admin-referral-button"
        onPress={() => goTo('ReferralDashboard')}
      />
      {FEATURE_FLAGS.SHOW_V4_ANALYTICS_GROUP_HEALTH && (
        <ColoredButton
          label="Group Health"
          icon="chart-line"
          color="#6A1B9A"
          testID="group-admin-health-button"
          onPress={() => goTo('GroupHealthDashboard')}
        />
      )}

      <DonationsSetup
        group={group}
        stripeLoading={stripeLoading}
        onEditPaymentLinks={() => goTo('PaymentLinksSetup')}
        onOpenStripeGuide={onOpenStripeGuide}
      />

      {FEATURE_FLAGS.SHOW_V4_ENTERPRISE_DATA_EXPORT && (
        <TouchableOpacity
          style={shared.adminButton}
          onPress={() => goTo('GroupDataExport', group.name || groupName)}
          testID="group-admin-export-button">
          <Icon
            name="database-export"
            size={16}
            color="#FFFFFF"
            style={shared.iconGap}
          />
          <Text style={shared.adminButtonText}>Export Group Data</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  whiteText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
});
