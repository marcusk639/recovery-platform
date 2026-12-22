import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MaterialDesignIconsIconName} from '@react-native-vector-icons/material-design-icons/static';
import FeatureTooltip from '../../../components/subscription/FeatureTooltip';
import type {GroupScopedRoute} from '../groupOverview/useGroupOverviewNavigation';

type ActionsProps = {
  canManage: boolean;
  onAddTransaction: () => void;
  onGenerateReport: () => void;
};

/** Add Transaction and Generate Report. The row is laid out even when empty. */
export function TreasuryActions({
  canManage,
  onAddTransaction,
  onGenerateReport,
}: ActionsProps) {
  return (
    <View style={styles.actionsContainer}>
      {canManage && (
        <>
          <FeatureTooltip
            featureId="treasury_add"
            title="Premium Feature: Treasury"
            description="Track income, expenses, and generate reports. Included in your subscription!">
            <TouchableOpacity
              style={styles.actionButton}
              onPress={onAddTransaction}
              testID="treasury-add-transaction-button">
              <Icon
                name="plus-circle-outline"
                size={20}
                color="#1976D2"
                style={styles.actionIcon}
              />
              <Text style={styles.actionButtonText}>Add Transaction</Text>
            </TouchableOpacity>
          </FeatureTooltip>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={onGenerateReport}
            testID="treasury-generate-report-button">
            <Icon
              name="file-chart"
              size={20}
              color="#1976D2"
              style={styles.actionIcon}
            />
            <Text style={styles.actionButtonText}>Generate Report</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

type LinkSpec = {
  screen: GroupScopedRoute;
  label: string;
  icon: MaterialDesignIconsIconName;
  iconColor: string;
  testID: string;
  visible: boolean;
};

type LinksProps = {
  canManage: boolean;
  showTrends: boolean;
  goTo: (screen: GroupScopedRoute) => void;
};

function buildLinks({canManage, showTrends}: LinksProps): LinkSpec[] {
  const link = (
    screen: GroupScopedRoute,
    label: string,
    icon: MaterialDesignIconsIconName,
    iconColor: string,
    testID: string,
    visible = canManage,
  ): LinkSpec => ({screen, label, icon, iconColor, testID, visible});
  return [
    link(
      'SavedTreasuryReports',
      'View Saved Reports',
      'history',
      '#757575',
      'treasury-saved-reports-button',
    ),
    link(
      'ManageRecurring',
      'Manage Recurring',
      'repeat',
      '#2196F3',
      'treasury-manage-recurring-button',
    ),
    link(
      'YearEndSummary',
      'Year-End Summary',
      'file-chart',
      '#2196F3',
      'treasury-year-end-summary-button',
    ),
    // V4.3 Trends & Reports: admin only, hidden behind a flag until groups
    // have enough history to chart.
    link(
      'TreasuryTrends',
      'Trends & Reports',
      'chart-areaspline',
      '#F57C00',
      'treasury-trends-button',
      showTrends,
    ),
  ];
}

/** Full-width links to the other treasury screens. */
export function TreasuryLinks(props: LinksProps) {
  return (
    <>
      {buildLinks(props)
        .filter(link => link.visible)
        .map(link => (
          <TouchableOpacity
            key={link.testID}
            style={styles.linkButton}
            onPress={() => props.goTo(link.screen)}
            testID={link.testID}>
            <Icon name={link.icon} size={20} color={link.iconColor} />
            <Text style={styles.linkButtonText}>{link.label}</Text>
            <Icon name="chevron-right" size={20} color="#9E9E9E" />
          </TouchableOpacity>
        ))}
    </>
  );
}

const styles = StyleSheet.create({
  actionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginHorizontal: 16,
    marginBottom: 16,
    marginTop: 0,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    flex: 1,
    marginHorizontal: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  actionIcon: {
    marginRight: 8,
  },
  actionButtonText: {
    color: '#1976D2',
    fontWeight: '600',
    fontSize: 14,
  },
  linkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 14,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  linkButtonText: {
    flex: 1,
    fontSize: 15,
    color: '#424242',
    marginLeft: 12,
  },
});
