import React from 'react';
import {View, Text, ScrollView, ActivityIndicator} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {ProfileStackParamList} from '../../types/navigation';
import {useJourneyData} from './myRecoveryJourney/useJourneyData';
import SobrietyCard from './myRecoveryJourney/SobrietyCard';
import MeetingsCard from './myRecoveryJourney/MeetingsCard';
import StepWorkCard from './myRecoveryJourney/StepWorkCard';
import GratitudeCard from './myRecoveryJourney/GratitudeCard';
import HighlightsCard from './myRecoveryJourney/HighlightsCard';
import {styles} from './myRecoveryJourney/styles';

type MyRecoveryJourneyNavProp = StackNavigationProp<ProfileStackParamList>;

const MyRecoveryJourneyScreen: React.FC = () => {
  const navigation = useNavigation<MyRecoveryJourneyNavProp>();
  const {journeyData, loading} = useJourneyData();

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#1976D2" />
        <Text style={styles.loadingText}>Loading your journey...</Text>
      </View>
    );
  }

  if (!journeyData) {
    return (
      <View style={styles.loadingContainer}>
        <Icon name="account-off" size={48} color="#BDBDBD" />
        <Text style={styles.emptyText}>No recovery data found.</Text>
      </View>
    );
  }

  const {
    sobrietyDays,
    sobrietyStartDate,
    checkInStreak,
    meetingsThisYear,
    meetingsByMonth,
    currentStep,
    totalSteps,
    stepStartDate,
    gratitudeEntriesThisYear,
    gratitudeLastEntry,
    gratitudeHeatmap,
  } = journeyData;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      testID="my-recovery-journey-scroll">
      {/* SOBRIETY */}
      <SobrietyCard
        sobrietyDays={sobrietyDays}
        sobrietyStartDate={sobrietyStartDate}
        onOpenTracker={() => navigation.navigate('SobrietyTracker')}
      />

      {/* MEETING ATTENDANCE */}
      <MeetingsCard
        meetingsThisYear={meetingsThisYear}
        meetingsByMonth={meetingsByMonth}
        checkInStreak={checkInStreak}
        onOpenStreak={() => navigation.navigate('CheckInStreak')}
      />

      {/* STEP WORK */}
      <StepWorkCard
        currentStep={currentStep}
        totalSteps={totalSteps}
        stepStartDate={stepStartDate}
        onOpenStepTracker={() => navigation.navigate('StepTracker')}
      />

      {/* GRATITUDE JOURNAL */}
      <GratitudeCard
        gratitudeEntriesThisYear={gratitudeEntriesThisYear}
        gratitudeLastEntry={gratitudeLastEntry}
        gratitudeHeatmap={gratitudeHeatmap}
        onOpenJournal={() => navigation.navigate('GratitudeJournal')}
      />

      {/* RECOVERY HIGHLIGHTS */}
      <HighlightsCard
        longestStreak={checkInStreak.longestStreak}
        currentStep={currentStep}
        totalSteps={totalSteps}
        gratitudeEntriesThisYear={gratitudeEntriesThisYear}
      />

      <View style={styles.footer} />
    </ScrollView>
  );
};

export default MyRecoveryJourneyScreen;
