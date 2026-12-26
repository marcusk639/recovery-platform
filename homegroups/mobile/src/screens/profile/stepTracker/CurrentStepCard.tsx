import React from 'react';
import {ActivityIndicator, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons/static';
import type {StepProgressDocument} from '../../../types/schema';
import {formatTimestamp} from './stepTrackerRules';
import {styles} from './styles';

type Props = {
  progress: StepProgressDocument;
  currentStep: number;
  stepStatement: string;
  isReadOnly: boolean;
  isLastStep: boolean;
  isCurrentStepCompleted: boolean;
  completingStep: boolean;
  onComplete: () => void;
};

/** The current step: label, statement, start date and complete button. */
const CurrentStepCard: React.FC<Props> = ({
  progress,
  currentStep,
  stepStatement,
  isReadOnly,
  isLastStep,
  isCurrentStepCompleted,
  completingStep,
  onComplete,
}) => (
  <View style={styles.card}>
    <Text style={styles.stepLabel}>
      {isCurrentStepCompleted && !isLastStep
        ? `Step ${currentStep} — Completed`
        : `Step ${currentStep}`}
    </Text>
    <Text style={styles.stepStatement}>
      <Text style={styles.stepNumber}>{currentStep}. </Text>
      {stepStatement}
    </Text>

    {progress.startedAt && (
      <Text style={styles.startedAt}>
        Started: {formatTimestamp(progress.startedAt)}
      </Text>
    )}

    {!isReadOnly && !isCurrentStepCompleted && (
      <TouchableOpacity
        style={[styles.completeButton, completingStep && styles.buttonDisabled]}
        onPress={onComplete}
        disabled={completingStep}>
        {completingStep ? (
          <ActivityIndicator color="#FFFFFF" size="small" />
        ) : (
          <Text style={styles.completeButtonText}>
            {isLastStep ? 'Complete the Steps' : `Mark Step ${currentStep} Complete`}
          </Text>
        )}
      </TouchableOpacity>
    )}

    {isCurrentStepCompleted && (
      <View style={styles.completedBadge}>
        <Icon name="checkmark-circle" size={20} color="#4CAF50" />
        <Text style={styles.completedBadgeText}>Step Completed</Text>
      </View>
    )}
  </View>
);

export default CurrentStepCard;
