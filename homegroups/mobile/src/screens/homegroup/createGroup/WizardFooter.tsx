import React from 'react';
import {View} from 'react-native';
import {Button} from '../../../components/common/Button';
import {styles} from './styles';

type Props = {
  currentStep: number;
  isLastStep: boolean;
  canContinue: boolean;
  isLoading: boolean;
  onBack: () => void;
  onNext: () => void;
};

/** Back (from step 2 on) and Next, which reads Create Group on step 4. */
const WizardFooter: React.FC<Props> = ({
  currentStep,
  isLastStep,
  canContinue,
  isLoading,
  onBack,
  onNext,
}) => (
  <View style={styles.footer}>
    {currentStep > 1 && (
      <Button
        style={styles.footerButton}
        size="medium"
        fullWidth={false}
        title="Back"
        onPress={onBack}
        variant="secondary"
        disabled={isLoading}
        testID="create-group-back-button"
      />
    )}
    <Button
      style={styles.footerButton}
      title={isLastStep ? 'Create Group' : 'Next'}
      onPress={onNext}
      disabled={isLoading || !canContinue}
      size="medium"
      fullWidth={false}
      testID="create-group-next-button"
    />
  </View>
);

export default WizardFooter;
