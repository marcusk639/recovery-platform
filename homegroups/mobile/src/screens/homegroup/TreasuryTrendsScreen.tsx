import React from 'react';
import {View, Text, ScrollView, ActivityIndicator} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {GroupStackParamList} from '../../types/navigation';
import {activeCategories} from './treasuryTrends/treasuryTrendsRules';
import {useTreasuryTrends} from './treasuryTrends/useTreasuryTrends';
import TrendsControls from './treasuryTrends/TrendsControls';
import IncomeExpensesCard from './treasuryTrends/IncomeExpensesCard';
import RunningBalanceCard from './treasuryTrends/RunningBalanceCard';
import CategoryBreakdownCard from './treasuryTrends/CategoryBreakdownCard';
import ExportCard from './treasuryTrends/ExportCard';
import {styles} from './treasuryTrends/styles';

type TreasuryTrendsRouteProp = RouteProp<GroupStackParamList, 'TreasuryTrends'>;
type TreasuryTrendsNavProp = StackNavigationProp<GroupStackParamList>;

const TreasuryTrendsScreen: React.FC = () => {
  const route = useRoute<TreasuryTrendsRouteProp>();
  const navigation = useNavigation<TreasuryTrendsNavProp>();
  const {groupId, groupName} = route.params;

  const {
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
  } = useTreasuryTrends(groupId, groupName);

  const activePieData = activeCategories(data, pieToggle);

  return (
    <View style={styles.container}>
      {/* Controls */}
      <TrendsControls
        granularity={granularity}
        periods={periods}
        onGranularityChange={handleGranularityChange}
        onPeriodsChange={handlePeriodsChange}
      />

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#F57C00" />
          <Text style={styles.loadingText}>Loading treasury trends...</Text>
        </View>
      ) : (
        <ScrollView style={styles.scroll} testID="treasury-trends-scroll">
          {data && (
            <>
              {/* INCOME vs EXPENSES */}
              <IncomeExpensesCard data={data} />

              {/* RUNNING BALANCE */}
              <RunningBalanceCard data={data} />

              {/* CATEGORY BREAKDOWN */}
              <CategoryBreakdownCard
                pieToggle={pieToggle}
                onPieToggle={setPieToggle}
                activePieData={activePieData}
              />

              {/* EXPORT */}
              <ExportCard
                exporting={exporting}
                onExport={handleExport}
                onYearEndReport={() =>
                  navigation.navigate('YearEndSummary', {groupId, groupName})
                }
              />

              <View style={styles.footer}>
                <Text style={styles.footerText}>
                  Updated{' '}
                  {new Date(data.computedAt).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              </View>
            </>
          )}

          {!data && !loading && (
            <View style={styles.loadingContainer}>
              <Icon name="chart-areaspline" size={48} color="#BDBDBD" />
              <Text style={styles.emptyText}>No treasury data</Text>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
};

export default TreasuryTrendsScreen;
