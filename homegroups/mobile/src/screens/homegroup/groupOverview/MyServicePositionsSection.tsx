import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ServicePosition} from '../../../types';
import {formatShortDate} from './groupOverviewRules';
import {shared} from './styles';

function termLabel(position: ServicePosition): string {
  const start = position.termStartDate
    ? formatShortDate(new Date(position.termStartDate))
    : 'Started';
  const end = position.termEndDate
    ? ` - ${formatShortDate(new Date(position.termEndDate))}`
    : '';
  return `Term: ${start}${end}`;
}

function PositionRow({position}: {position: ServicePosition}) {
  return (
    <View style={styles.item} testID={`my-position-${position.id}`}>
      <View style={styles.header}>
        <Icon
          name="star-circle"
          size={20}
          color="#FFA000"
          style={styles.icon}
        />
        <Text style={styles.name}>{position.name}</Text>
      </View>
      {position.description && (
        <Text style={styles.description}>{position.description}</Text>
      )}
      {(position.termStartDate || position.termEndDate) && (
        <View style={styles.term}>
          <Icon name="calendar-range" size={14} color="#757575" />
          <Text style={styles.termText}>{termLabel(position)}</Text>
        </View>
      )}
    </View>
  );
}

export function MyServicePositionsSection({
  positions,
}: {
  positions: ServicePosition[];
}) {
  return (
    <View style={shared.section} testID="my-service-positions-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Your Service Positions</Text>
        <Icon name="badge-account" size={20} color="#2196F3" />
      </View>
      {positions.map(position => (
        <PositionRow key={position.id} position={position} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  item: {
    backgroundColor: '#FFF8E1',
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#FFA000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  icon: {
    marginRight: 8,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
  },
  description: {
    fontSize: 14,
    color: '#616161',
    marginLeft: 28,
    marginBottom: 4,
  },
  term: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 28,
    marginTop: 4,
  },
  termText: {
    fontSize: 12,
    color: '#757575',
    marginLeft: 4,
  },
});
