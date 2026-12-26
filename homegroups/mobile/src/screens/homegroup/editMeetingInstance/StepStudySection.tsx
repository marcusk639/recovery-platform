import React from 'react';
import {Text, TextInput} from 'react-native';
import {isAcceptedStepInput} from './editMeetingInstanceRules';
import {styles} from './styles';

type Props = {
  currentStep: string;
  onChangeStep: (step: string) => void;
};

/** V3.5: the step being studied, for step study meetings. */
const StepStudySection: React.FC<Props> = ({currentStep, onChangeStep}) => (
  <>
    <Text style={styles.sectionTitle}>Step Study</Text>
    <Text style={styles.label}>Step being studied (1–12)</Text>
    <TextInput
      style={styles.input}
      value={currentStep}
      onChangeText={text => {
        // Only allow digits 1-12
        if (isAcceptedStepInput(text)) {
          onChangeStep(text);
        }
      }}
      placeholder="Enter step number (1-12)"
      keyboardType="number-pad"
      maxLength={2}
    />
  </>
);

export default StepStudySection;
