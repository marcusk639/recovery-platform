import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {
  VictoryChart,
  VictoryAxis,
  VictoryTheme,
  VictoryArea,
} from 'victory-native';
import {
  CHART_WIDTH,
  formatCurrency,
  TreasuryTrendsResult,
} from './treasuryTrendsRules';
import {styles} from './styles';

/** The running-balance area chart and the current balance badge. */
const RunningBalanceCard: React.FC<{data: TreasuryTrendsResult}> = ({data}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="trending-up" size={20} color="#F57C00" />
      <Text style={styles.cardTitle}>Running Balance</Text>
    </View>
    {data.trend.some(p => p.runningBalance !== undefined) ? (
      <>
        <VictoryChart
          width={CHART_WIDTH}
          height={200}
          theme={VictoryTheme.material}
          domainPadding={{x: 20}}>
          <VictoryAxis
            style={{
              tickLabels: {fontSize: 10, fill: '#757575'},
              grid: {stroke: 'none'},
            }}
          />
          <VictoryAxis
            dependentAxis
            tickFormat={v => `$${v}`}
            style={{
              tickLabels: {fontSize: 10, fill: '#757575'},
              grid: {stroke: '#F0F0F0'},
            }}
          />
          <VictoryArea
            data={data.trend
              .filter(p => p.runningBalance !== undefined)
              .map(p => ({
                x: p.label,
                y: p.runningBalance,
              }))}
            style={{
              data: {
                fill: '#FFF3E0',
                stroke: '#F57C00',
                strokeWidth: 2,
              },
            }}
            animate={{duration: 400}}
          />
        </VictoryChart>
        <View style={styles.balanceBadge}>
          <Text style={styles.balanceBadgeLabel}>Current Balance</Text>
          <Text style={styles.balanceBadgeValue}>
            {formatCurrency(data.currentBalance)}
          </Text>
        </View>
      </>
    ) : (
      <View style={styles.emptyState}>
        <Icon name="cash-off" size={40} color="#BDBDBD" />
        <Text style={styles.emptyText}>No balance data.</Text>
      </View>
    )}
  </View>
);

export default RunningBalanceCard;
