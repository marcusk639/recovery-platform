import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {
  VictoryChart,
  VictoryBar,
  VictoryAxis,
  VictoryTheme,
  VictoryGroup,
} from 'victory-native';
import {
  CHART_WIDTH,
  formatCurrency,
  TreasuryTrendsResult,
} from './treasuryTrendsRules';
import {styles} from './styles';

/** Income and expense bars per period, with the all-period totals. */
const IncomeExpensesCard: React.FC<{data: TreasuryTrendsResult}> = ({data}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="cash-multiple" size={20} color="#F57C00" />
      <Text style={styles.cardTitle}>Income vs. Expenses</Text>
    </View>
    {data.trend.length > 0 ? (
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
          <VictoryGroup offset={12}>
            <VictoryBar
              data={data.trend.map(p => ({x: p.label, y: p.income}))}
              style={{data: {fill: '#4CAF50', width: 10}}}
              animate={{duration: 400}}
            />
            <VictoryBar
              data={data.trend.map(p => ({
                x: p.label,
                y: p.expenses,
              }))}
              style={{data: {fill: '#F44336', width: 10}}}
              animate={{duration: 400}}
            />
          </VictoryGroup>
        </VictoryChart>
        <View style={styles.summaryRow}>
          <Text style={styles.summaryText}>
            Total Income:{' '}
            <Text style={styles.summaryGreen}>
              {formatCurrency(data.totalIncomeAllPeriods)}
            </Text>
          </Text>
          <Text style={styles.summaryText}>
            Total Expenses:{' '}
            <Text style={styles.summaryRed}>
              {formatCurrency(data.totalExpensesAllPeriods)}
            </Text>
          </Text>
        </View>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, styles.legendDotIncome]} />
            <Text style={styles.legendText}>Income</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, styles.legendDotExpense]} />
            <Text style={styles.legendText}>Expenses</Text>
          </View>
        </View>
      </>
    ) : (
      <View style={styles.emptyState}>
        <Icon name="cash-remove" size={40} color="#BDBDBD" />
        <Text style={styles.emptyText}>No transaction data yet.</Text>
      </View>
    )}
  </View>
);

export default IncomeExpensesCard;
