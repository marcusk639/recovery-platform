import React from 'react';
import {Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ReportAction, ReportStatus} from '../../../types/schema';
import {actionLabel, getStatusColor, statusLabel} from './reportDetailRules';
import {styles} from './styles';

type Props = {status: ReportStatus; action?: ReportAction};

/** Tinted banner with the report's status and, once acted on, its action. */
export function StatusBanner({status, action}: Props) {
  const color = getStatusColor(status);
  return (
    <View style={[styles.statusBanner, {backgroundColor: color + '15'}]}>
      <Icon
        name={
          status === 'pending'
            ? 'clock-outline'
            : status === 'actioned'
            ? 'check-circle'
            : status === 'dismissed'
            ? 'close-circle'
            : 'eye'
        }
        size={24}
        color={color}
      />
      <Text style={[styles.statusText, {color}]}>{statusLabel(status)}</Text>
      {action && (
        <Text style={styles.actionText}>Action: {actionLabel(action)}</Text>
      )}
    </View>
  );
}
