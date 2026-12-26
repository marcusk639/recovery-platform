import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {getStepStartDaysAgo} from './myRecoveryJourneyRules';
import {styles} from './styles';

interface Props {
  currentStep: number;
  totalSteps: number;
  stepStartDate: Date | null;
  onOpenStepTracker: () => void;
}

/** The current step, the grid of step circles and the tracker link. */
const StepWorkCard: React.FC<Props> = ({
  currentStep,
  totalSteps,
  stepStartDate,
  onOpenStepTracker,
}) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <Icon name="stairs" size={20} color="#7B1FA2" />
      <Text style={styles.cardTitle}>Step Work</Text>
    </View>
    <Text style={styles.stepProgress}>
      Step {currentStep} of {totalSteps}
    </Text>

    {/* Steps grid */}
    <View style={styles.stepsGrid}>
      {Array.from({length: totalSteps}, (_, i) => i + 1).map(step => {
        const completed = step < currentStep;
        const current = step === currentStep;
        return (
          <TouchableOpacity
            key={step}
            style={[
              styles.stepCircle,
              completed && styles.stepCircleCompleted,
              current && styles.stepCircleCurrent,
            ]}
            onPress={onOpenStepTracker}
            testID={`step-circle-${step}`}>
            <Text
              style={[
                styles.stepCircleText,
                (completed || current) && styles.stepCircleTextDone,
              ]}>
              {step}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>

    {stepStartDate && currentStep > 0 && (
      <Text style={styles.stepSubtext}>
        Started Step {currentStep} {getStepStartDaysAgo(stepStartDate)}
      </Text>
    )}

    <TouchableOpacity
      style={styles.seeMoreLink}
      onPress={onOpenStepTracker}
      testID="step-tracker-link">
      <Text style={styles.seeMoreText}>Open Step Tracker →</Text>
    </TouchableOpacity>
  </View>
);

export default StepWorkCard;
