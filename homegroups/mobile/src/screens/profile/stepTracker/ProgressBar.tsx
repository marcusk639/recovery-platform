import React from 'react';
import {Text, View} from 'react-native';
import type {CompletedStep} from '../../../types/schema';
import {isStepCompleted} from './stepTrackerRules';
import {styles} from './styles';

type Props = {completedSteps: CompletedStep[]; currentStep: number};

/** Twelve dots: ticked when completed, numbered when current. */
const ProgressBar: React.FC<Props> = ({completedSteps, currentStep}) => {
  return (
    <View style={styles.progressBarContainer}>
      <View style={styles.progressBar}>
        {Array.from({length: 12}, (_, i) => {
          const stepNum = i + 1;
          const isCompleted = isStepCompleted(completedSteps, stepNum);
          const isCurrent = stepNum === currentStep;
          return (
            <View
              key={stepNum}
              style={[
                styles.progressDot,
                isCompleted && styles.progressDotCompleted,
                isCurrent && !isCompleted && styles.progressDotCurrent,
              ]}>
              {(isCompleted || isCurrent) && (
                <Text style={styles.progressDotText}>
                  {isCompleted ? '✓' : String(stepNum)}
                </Text>
              )}
            </View>
          );
        })}
      </View>
      <Text style={styles.progressLabel}>
        {completedSteps.length} of 12 steps completed
      </Text>
    </View>
  );
};

export default ProgressBar;
