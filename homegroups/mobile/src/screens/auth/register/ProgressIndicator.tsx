import React from 'react';
import {Text, View} from 'react-native';
import {styles} from './styles';

const STEPS = [
  {n: 1, label: 'Account'},
  {n: 2, label: 'Profile'},
  {n: 3, label: 'Terms'},
];

/** The three numbered circles and the lines between them; steps up to `step` are lit. */
export default function ProgressIndicator({
  step,
}: {
  step: number;
}): React.ReactElement {
  return (
    <View style={styles.progressContainer}>
      {STEPS.map(({n, label}) => (
        <React.Fragment key={n}>
          {n > 1 && (
            <View
              style={[
                styles.progressLine,
                step >= n ? styles.activeProgressLine : {},
              ]}
            />
          )}
          <View style={styles.progressStep}>
            <View
              style={[styles.stepCircle, step >= n ? styles.activeStep : {}]}>
              <Text
                style={[
                  styles.stepNumber,
                  step >= n ? styles.activeStepNumber : {},
                ]}>
                {String(n)}
              </Text>
            </View>
            <Text
              style={[
                styles.stepLabel,
                step >= n ? styles.activeStepLabel : {},
              ]}>
              {label}
            </Text>
          </View>
        </React.Fragment>
      ))}
    </View>
  );
}
