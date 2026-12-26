import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {VictoryPie} from 'victory-native';
import {
  CategoryTotal,
  formatCurrency,
  PIE_COLORS,
  PieToggle,
} from './treasuryTrendsRules';
import {styles} from './styles';

type Props = {
  pieToggle: PieToggle;
  onPieToggle: (t: PieToggle) => void;
  activePieData: CategoryTotal[];
};

/** "Where Did the Money Go?": the Expenses/Income pie and its legend. */
const CategoryBreakdownCard: React.FC<Props> = ({
  pieToggle,
  onPieToggle,
  activePieData,
}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="chart-pie" size={20} color="#F57C00" />
      <Text style={styles.cardTitle}>Where Did the Money Go?</Text>
    </View>
    {/* Toggle */}
    <View style={styles.pieToggleRow}>
      {(['expense', 'income'] as PieToggle[]).map(t => (
        <TouchableOpacity
          key={t}
          style={[
            styles.pieToggleBtn,
            pieToggle === t && styles.pieToggleBtnActive,
          ]}
          onPress={() => onPieToggle(t)}
          testID={`pie-toggle-${t}`}>
          <Text
            style={[
              styles.pieToggleText,
              pieToggle === t && styles.pieToggleTextActive,
            ]}>
            {t === 'expense' ? 'Expenses' : 'Income'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>

    {activePieData.length > 0 ? (
      <>
        <View style={styles.chartContainer}>
          <VictoryPie
            width={220}
            height={220}
            data={activePieData.slice(0, 10).map(c => ({
              x: c.category,
              y: c.total,
              label: `${c.percentage}%`,
            }))}
            colorScale={PIE_COLORS}
            style={{
              labels: {fontSize: 10, fill: '#212121'},
            }}
            innerRadius={50}
            animate={{duration: 400}}
          />
        </View>
        {/* Legend */}
        {activePieData.slice(0, 10).map((c, i) => (
          <View key={c.category} style={styles.pieLegendItem}>
            <View
              style={[
                styles.pieLegendDot,
                {backgroundColor: PIE_COLORS[i % PIE_COLORS.length]},
              ]}
            />
            <Text style={styles.pieLegendCategory} numberOfLines={1}>
              {c.category}
            </Text>
            <Text style={styles.pieLegendPercent}>{c.percentage}%</Text>
            <Text style={styles.pieLegendAmount}>
              {formatCurrency(c.total)}
            </Text>
          </View>
        ))}
      </>
    ) : (
      <View style={styles.emptyState}>
        <Icon name="chart-pie-outline" size={40} color="#BDBDBD" />
        <Text style={styles.emptyText}>No category data.</Text>
      </View>
    )}
  </View>
);

export default CategoryBreakdownCard;
