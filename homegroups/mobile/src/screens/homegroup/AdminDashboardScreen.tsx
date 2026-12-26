import React from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {GroupStackParamList} from '../../types/navigation';
import {useDashboardMetrics} from './adminDashboard/useDashboardMetrics';
import {formatComputedAt} from './adminDashboard/adminDashboardRules';
import {PeriodSelector} from './adminDashboard/PeriodSelector';
import {DonationCallout} from './adminDashboard/DonationCallout';
import {
  ActivitySection,
  MembersSection,
  TreasurySection,
  MeetingsSection,
} from './adminDashboard/MetricSections';
import {EngagementSection} from './adminDashboard/EngagementSection';
import {styles} from './adminDashboard/styles';

type AdminDashboardRouteProp = RouteProp<GroupStackParamList, 'AdminDashboard'>;

type AdminDashboardNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'AdminDashboard'
>;

const AdminDashboardScreen: React.FC = () => {
  const route = useRoute<AdminDashboardRouteProp>();
  const {groupId, groupName} = route.params;
  const navigation = useNavigation<AdminDashboardNavigationProp>();
  const {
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
  } = useDashboardMetrics(groupId);

  if (loading && !metrics) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1976D2" />
        <Text style={styles.loadingText}>Loading dashboard...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Period Selector */}
      <PeriodSelector period={period} onChange={handlePeriodChange} />

      {error ? (
        <View style={styles.errorContainer}>
          <Icon name="alert-circle-outline" size={40} color="#D32F2F" />
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => loadMetrics(period)}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollContainer}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
          }
          testID="admin-dashboard-scroll">
          {loading && (
            <View style={styles.inlineLoadingContainer}>
              <ActivityIndicator size="small" color="#1976D2" />
            </View>
          )}

          {/* 7th Tradition Donations Callout */}
          <DonationCallout
            onPress={() =>
              navigation.navigate('GroupDonation', {groupId, groupName})
            }
          />

          {metrics && (
            <>
              <ActivitySection metrics={metrics} />
              <MembersSection metrics={metrics} />
              <TreasurySection metrics={metrics} />
              <MeetingsSection metrics={metrics} />
              <EngagementSection
                engagementLoading={engagementLoading}
                engagementMetrics={engagementMetrics}
              />

              {/* Computed At Footer */}
              <View style={styles.footer}>
                <Text style={styles.footerText}>
                  Last updated:{' '}
                  {formatComputedAt(metrics.computedAt)}
                </Text>
              </View>
            </>
          )}

          {!metrics && !loading && (
            <View style={styles.emptyContainer}>
              <Icon name="chart-box-outline" size={48} color="#BDBDBD" />
              <Text style={styles.emptyText}>No data available</Text>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
};

export default AdminDashboardScreen;
