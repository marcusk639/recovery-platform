import React from 'react';
import {View, Text} from 'react-native';
import {statusBadge} from './electionDetailRules';
import {styles} from './styles';

/** The header's status pill: NOMINATIONS, VOTING or CLOSED. */
const ElectionHeaderBadge: React.FC<{status: string}> = ({status}) => {
  const {color, label} = statusBadge(status);
  return (
    <View style={[styles.headerBadge, {backgroundColor: color}]}>
      <Text style={styles.headerBadgeText}>{label}</Text>
    </View>
  );
};

export default ElectionHeaderBadge;
