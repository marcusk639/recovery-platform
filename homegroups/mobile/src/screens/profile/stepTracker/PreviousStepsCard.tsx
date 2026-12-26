import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons/static';
import type {CompletedStep} from '../../../types/schema';
import {formatTimestamp, sortedByStep} from './stepTrackerRules';
import {styles} from './styles';

type Props = {
  completedSteps: CompletedStep[];
  expanded: boolean;
  onToggle: () => void;
};

/** Previous Steps: a header that expands to one row per completed step. */
const PreviousStepsCard: React.FC<Props> = ({
  completedSteps,
  expanded,
  onToggle,
}) => (
  <View style={styles.card}>
    <TouchableOpacity style={styles.sectionHeaderRow} onPress={onToggle}>
      <Text style={styles.sectionTitle}>
        Previous Steps ({completedSteps.length})
      </Text>
      <Icon
        name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'}
        size={20}
        color="#757575"
      />
    </TouchableOpacity>

    {expanded &&
      sortedByStep(completedSteps).map(cs => (
        <View key={cs.step} style={styles.completedStepRow}>
          <View style={styles.completedStepIcon}>
            <Icon name="checkmark-circle" size={20} color="#4CAF50" />
          </View>
          <View style={styles.completedStepInfo}>
            <Text style={styles.completedStepLabel}>Step {cs.step}</Text>
            <Text style={styles.completedStepDate}>
              Completed {formatTimestamp(cs.completedAt)} •{' '}
              {cs.durationDays} {cs.durationDays === 1 ? 'day' : 'days'}
            </Text>
          </View>
        </View>
      ))}
  </View>
);

export default PreviousStepsCard;
