// mobile/src/screens/profile/StepTrackerScreen.tsx
import React, {useState} from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import Icon from '@react-native-vector-icons/ionicons/static';
import CurrentStepCard from './stepTracker/CurrentStepCard';
import NotesCard from './stepTracker/NotesCard';
import PreviousStepsCard from './stepTracker/PreviousStepsCard';
import ProgressBar from './stepTracker/ProgressBar';
import SponsorSharingCard from './stepTracker/SponsorSharingCard';
import {isStepCompleted, stepStatementFor} from './stepTracker/stepTrackerRules';
import {styles} from './stepTracker/styles';
import {useSponsorAccess} from './stepTracker/useSponsorAccess';
import {useStepActions} from './stepTracker/useStepActions';
import {useStepNoteEditor} from './stepTracker/useStepNoteEditor';
import {useStepTrackerData} from './stepTracker/useStepTrackerData';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const StepTrackerScreen: React.FC = () => {
  const {
    isReadOnly,
    currentStep,
    completedSteps,
    progress,
    loading,
    currentStepNote,
  } = useStepTrackerData();

  const {noteContent, setNoteContent, isNotePrivate, handleSaveNote} =
    useStepNoteEditor(currentStep, currentStepNote, isReadOnly);
  const {allowSponsorAccess, togglingAccess, handleToggleSponsorAccess} =
    useSponsorAccess(progress, isReadOnly);
  const {completingStep, handleCompleteStep, handleStartStepWork} =
    useStepActions(currentStep, progress, isReadOnly);
  const [previousStepsExpanded, setPreviousStepsExpanded] = useState(false);

  // ---------------------------------------------------------------------------
  // Loading / empty states
  // ---------------------------------------------------------------------------

  if (loading && !progress) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#2196F3" />
          <Text style={styles.loadingText}>Loading step progress...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!progress) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <ScrollView contentContainerStyle={styles.centeredContent}>
          <Icon name="book-outline" size={64} color="#BDBDBD" />
          <Text style={styles.emptyTitle}>Step Work</Text>
          <Text style={styles.emptySubtitle}>
            Track your journey through the 12 steps. Your progress and notes are
            private by default.
          </Text>
          {!isReadOnly && (
            <TouchableOpacity
              style={styles.startButton}
              onPress={handleStartStepWork}>
              <Text style={styles.startButtonText}>Begin Step Work</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ---------------------------------------------------------------------------
  // Main render
  // ---------------------------------------------------------------------------

  const stepStatement = stepStatementFor(currentStep);
  const isLastStep = currentStep === 12;
  const isCurrentStepCompleted = isStepCompleted(completedSteps, currentStep);

  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled">
        {/* Progress Bar */}
        <ProgressBar completedSteps={completedSteps} currentStep={currentStep} />

        {/* Current Step Card */}
        <CurrentStepCard
          progress={progress}
          currentStep={currentStep}
          stepStatement={stepStatement}
          isReadOnly={isReadOnly}
          isLastStep={isLastStep}
          isCurrentStepCompleted={isCurrentStepCompleted}
          completingStep={completingStep}
          onComplete={handleCompleteStep}
        />

        {/* Notes Section */}
        <NotesCard
          isReadOnly={isReadOnly}
          currentStepNote={currentStepNote}
          noteContent={noteContent}
          onChangeNote={setNoteContent}
          onSaveNote={handleSaveNote}
          isNotePrivate={isNotePrivate}
        />

        {/* Sponsor Sharing Toggle — only for own view */}
        {!isReadOnly && (
          <SponsorSharingCard
            progress={progress}
            togglingAccess={togglingAccess}
            allowSponsorAccess={allowSponsorAccess}
            onToggle={handleToggleSponsorAccess}
          />
        )}

        {/* Previous Steps (collapsible) */}
        {completedSteps.length > 0 && (
          <PreviousStepsCard
            completedSteps={completedSteps}
            expanded={previousStepsExpanded}
            onToggle={() => setPreviousStepsExpanded(prev => !prev)}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default StepTrackerScreen;
