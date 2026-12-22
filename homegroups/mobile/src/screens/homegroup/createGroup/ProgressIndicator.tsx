import React from 'react';
import {Text, View} from 'react-native';
import {styles} from './styles';

const STEP_LABELS = ['Group Basics', 'Meeting Schedule', 'Location', 'Payment'];

/** The four numbered steps; every step reached so far is highlighted. */
const ProgressIndicator: React.FC<{currentStep: number}> = ({currentStep}) => (
  <View style={styles.progressContainer}>
    {STEP_LABELS.map((label, index) => {
      const step = index + 1;
      const reached = currentStep >= step;
      return (
        <React.Fragment key={label}>
          {index > 0 && <View style={styles.progressLine} />}
          <View style={styles.progressStep}>
            <View style={[styles.stepCircle, reached ? styles.activeStep : {}]}>
              <Text
                style={[
                  styles.stepNumber,
                  reached ? styles.activeStepNumber : {},
                ]}>
                {step}
              </Text>
            </View>
            <Text
              style={[styles.stepLabel, reached ? styles.activeStepLabel : {}]}>
              {label}
            </Text>
          </View>
        </React.Fragment>
      );
    })}
  </View>
);

export default ProgressIndicator;
