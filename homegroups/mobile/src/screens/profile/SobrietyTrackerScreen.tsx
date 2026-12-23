import React from 'react';
import {ActivityIndicator, ScrollView, Text} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {TAB_ROOT_EDGES} from '../../navigation/safeAreaEdges';
import {useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {useAppSelector} from '../../store';
import {selectUserData} from '../../store/slices/authSlice';
import {CelebrationModal} from './sobrietyTracker/CelebrationModal';
import {CounterCard} from './sobrietyTracker/CounterCard';
import {MilestoneSection} from './sobrietyTracker/MilestoneSection';
import {NoDatePrompt} from './sobrietyTracker/NoDatePrompt';
import {ProgressCard} from './sobrietyTracker/ProgressCard';
import {StatsRow} from './sobrietyTracker/StatsRow';
import {ScrollTitle, TrackerHeader} from './sobrietyTracker/TrackerHeader';
import {styles} from './sobrietyTracker/styles';
import {useMedallionScroll} from './sobrietyTracker/useMedallionScroll';
import {useSobrietyProgress} from './sobrietyTracker/useSobrietyProgress';

const SobrietyTrackerScreen: React.FC = () => {
  const navigation = useNavigation<StackNavigationProp<any>>();
  const userData = useAppSelector(selectUserData);
  const progress = useSobrietyProgress(userData?.sobrietyStartDate);
  const {scrollViewRef, onMilestonePress} = useMedallionScroll(
    progress.currentMilestoneIndex,
    progress.loading,
  );

  if (progress.loading) {
    return (
      <SafeAreaView edges={TAB_ROOT_EDGES} style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Loading your sobriety journey...</Text>
      </SafeAreaView>
    );
  }

  if (!userData?.sobrietyStartDate) {
    return (
      <SafeAreaView edges={TAB_ROOT_EDGES} style={styles.container}>
        <NoDatePrompt onGoToProfile={() => navigation.popTo('ProfileMain')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={TAB_ROOT_EDGES}
      style={styles.container}
      testID="sobriety-tracker-screen">
      <TrackerHeader onBack={() => navigation.goBack()} />

      <ScrollView style={styles.scrollViewContent}>
        <ScrollTitle />
        <CounterCard
          days={progress.sobrietyDays}
          hours={progress.sobrietyHours}
          minutes={progress.sobrietyMinutes}
          sobrietyStartDate={userData.sobrietyStartDate}
        />
        <StatsRow days={progress.sobrietyDays} />
        <ProgressCard
          days={progress.sobrietyDays}
          currentIndex={progress.currentMilestoneIndex}
          nextIndex={progress.nextMilestoneIndex}
          progressAnim={progress.progressAnim}
        />
        <MilestoneSection
          days={progress.sobrietyDays}
          currentIndex={progress.currentMilestoneIndex}
          nextIndex={progress.nextMilestoneIndex}
          newMilestone={progress.newMilestone}
          scrollViewRef={scrollViewRef}
          onMilestonePress={onMilestonePress}
        />
      </ScrollView>
      {progress.showCelebration && progress.newMilestone && (
        <CelebrationModal
          milestone={progress.newMilestone}
          confettiRef={progress.confettiRef}
          onClose={progress.closeCelebration}
        />
      )}
    </SafeAreaView>
  );
};

export default SobrietyTrackerScreen;
