import React, {useContext} from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  View,
} from 'react-native';
import {HeaderHeightContext} from '@react-navigation/elements';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import ErrorBoundary from '../../components/error/ErrorBoundary';
import {useKeyboardAvoidance} from '../../hooks/useKeyboardAvoidance';
import GroupBasicsStep from './createGroup/GroupBasicsStep';
import GroupLocationStep from './createGroup/GroupLocationStep';
import MeetingScheduleStep from './createGroup/MeetingScheduleStep';
import PaymentStep from './createGroup/PaymentStep';
import ProgressIndicator from './createGroup/ProgressIndicator';
import WizardFooter from './createGroup/WizardFooter';
import {styles} from './createGroup/styles';
import {
  LAST_STEP,
  useCreateGroupWizard,
} from './createGroup/useCreateGroupWizard';

/**
 * Four-step wizard that creates a group: basics, meeting schedule, group
 * location and payment. Route param `meeting` prefills it.
 */
const CreateGroupScreen: React.FC = () => {
  const wizard = useCreateGroupWizard();
  // Under the stack header the avoider's frame starts below it, so the
  // offset is the header height on iOS too, or the footer stays covered.
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const keyboardAvoidance = useKeyboardAvoidance(headerHeight);
  const {currentStep, errors, editor} = wizard;

  // Unreachable guard kept from the original: show the first meeting when
  // the index points past the list.
  if (
    currentStep === 2 &&
    editor.meetings.length > 0 &&
    !editor.currentMeeting
  ) {
    editor.setCurrentMeetingIndex(0);
  }

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return <GroupBasicsStep basics={wizard.basics} errors={errors} />;
      case 2:
        return (
          <MeetingScheduleStep
            editor={editor}
            errors={errors}
            groupName={wizard.basics.groupName}
          />
        );
      case 3:
        return <GroupLocationStep place={wizard.place} errors={errors} />;
      case 4:
        return <PaymentStep onCardChange={wizard.setCardDetails} />;
      default:
        return null;
    }
  };

  const isLastStep = currentStep === LAST_STEP;
  return (
    <ErrorBoundary>
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <KeyboardAvoidingView
          {...keyboardAvoidance}
          style={styles.keyboardAvoidingView}>
          <ProgressIndicator currentStep={currentStep} />

          {/* The multiline description has no return-to-dismiss, so dragging
              the form closes the keyboard. */}
          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentContainer}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled">
            {renderStepContent()}
          </ScrollView>

          <WizardFooter
            currentStep={currentStep}
            isLastStep={isLastStep}
            canContinue={
              !(
                isLastStep &&
                (!wizard.cardDetails?.complete || wizard.isCreated)
              )
            }
            isLoading={wizard.isLoading}
            onBack={wizard.prevStep}
            onNext={wizard.nextStep}
          />

          {wizard.isLoading && (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color="#2196F3" />
            </View>
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ErrorBoundary>
  );
};

export default CreateGroupScreen;
