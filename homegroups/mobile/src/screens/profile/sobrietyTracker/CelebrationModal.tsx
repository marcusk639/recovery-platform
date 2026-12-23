import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import type {MilestoneConfig} from './milestones';
import {AnimatedView, LottieViewFallback} from './placeholders';

type Props = {
  milestone: MilestoneConfig;
  confettiRef: React.RefObject<any>;
  onClose: () => void;
};

/** The full-screen overlay shown on the day a milestone is reached. */
export function CelebrationModal({milestone, confettiRef, onClose}: Props) {
  return (
    <View
      style={styles.celebrationOverlay}
      testID={`sobriety-celebration-modal-${milestone.key}`}>
      <View style={styles.celebrationContainer}>
        <LottieViewFallback
          ref={confettiRef}
          source={require('../../../assets/animations/confetti.json')}
          style={styles.confetti}
          loop={false}
        />

        <AnimatedView animation="bounceIn" style={styles.celebrationContent}>
          <Text style={styles.celebrationTitle}>Congratulations!</Text>
          <Text style={styles.celebrationSubtitle}>
            You've reached {milestone.label} of sobriety!
          </Text>

          <View
            style={[
              styles.celebrationMedallion,
              {backgroundColor: milestone.color},
            ]}>
            <Text style={styles.celebrationMedallionText}>
              {milestone.label}
            </Text>
            <Text style={styles.celebrationMedallionDays}>
              {milestone.days} Days
            </Text>
          </View>

          <Text style={styles.celebrationMessage}>{milestone.description}</Text>

          <TouchableOpacity
            style={styles.closeCelebrationButton}
            onPress={onClose}
            testID="sobriety-celebration-close-button">
            <Text style={styles.closeCelebrationText}>Continue</Text>
          </TouchableOpacity>
        </AnimatedView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  celebrationOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  celebrationContainer: {
    width: '90%',
    maxWidth: 350,
    alignItems: 'center',
  },
  confetti: {
    width: '100%',
    height: 300,
    position: 'absolute',
    top: -50,
    left: 0,
    right: 0,
  },
  celebrationContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  celebrationTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#2196F3',
    marginBottom: 8,
  },
  celebrationSubtitle: {
    fontSize: 16,
    textAlign: 'center',
    color: '#424242',
    marginBottom: 24,
  },
  celebrationMedallion: {
    width: 120,
    height: 120,
    borderRadius: 60,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 5,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 6,
  },
  celebrationMedallionText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  celebrationMedallionDays: {
    fontSize: 14,
    color: '#FFFFFF',
    marginTop: 4,
    textAlign: 'center',
  },
  celebrationMessage: {
    fontSize: 16,
    color: '#616161',
    textAlign: 'center',
    marginBottom: 24,
    fontStyle: 'italic',
    lineHeight: 22,
  },
  closeCelebrationButton: {
    backgroundColor: '#2196F3',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
  },
  closeCelebrationText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
