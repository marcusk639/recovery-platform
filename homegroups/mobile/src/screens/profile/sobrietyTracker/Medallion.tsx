import React from 'react';
import {
  Animated,
  Dimensions,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {MilestoneConfig} from './milestones';

const WINDOW_WIDTH = Dimensions.get('window').width;

type Props = {
  milestone: MilestoneConfig;
  isEarned: boolean;
  isCurrent: boolean;
  isNewlyEarned: boolean;
  onPress: () => void;
};

/**
 * One milestone chip. Earned chips are pressable and ticked; the rest are
 * dimmed, locked and disabled. The current chip gets a white border and a
 * stronger shadow; a chip earned today is drawn slightly larger.
 */
export function Medallion({
  milestone,
  isEarned,
  isCurrent,
  isNewlyEarned,
  onPress,
}: Props) {
  const chipStyle = {
    backgroundColor: milestone.color,
    borderColor: isCurrent ? '#FFFFFF' : '#BDBDBD',
    shadowColor: isCurrent ? '#FFFFFF' : milestone.color,
  };
  const depthStyle = {
    transform: [{scale: isNewlyEarned ? 1.1 : 1}],
    elevation: isCurrent ? 10 : 5,
    shadowOpacity: isCurrent ? 0.5 : 0.2,
    shadowRadius: isCurrent ? 8 : 4,
    shadowOffset: {width: 0, height: isCurrent ? 4 : 2},
  };

  return (
    <TouchableOpacity
      style={styles.medallionPressableArea}
      onPress={onPress}
      disabled={!isEarned}
      activeOpacity={0.8}
      testID={`sobriety-medallion-${milestone.key}`}>
      <Animated.View
        style={[
          styles.medallionContainer,
          chipStyle,
          !isEarned && styles.unearnedMedallion,
          depthStyle,
        ]}>
        {/* Placeholder until there are medallion images: swap in an Image
            from a key-to-source map, styled with a medallionImage style. */}
        <View style={styles.medallionContentPlaceholder}>
          <Text style={styles.medallionText}>{milestone.label}</Text>
          <Text style={styles.medallionDays}>{milestone.days} Days</Text>
        </View>

        {isEarned && (
          <View style={styles.earnedBadge}>
            <Icon name="check-circle" size={24} color="#4CAF50" />
          </View>
        )}
      </Animated.View>
      {!isEarned && (
        <View style={styles.lockOverlay}>
          <Icon name="lock" size={30} color="rgba(255, 255, 255, 0.7)" />
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  medallionPressableArea: {
    width: WINDOW_WIDTH * 0.45,
    height: WINDOW_WIDTH * 0.45,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 8,
    position: 'relative',
  },
  medallionContainer: {
    width: WINDOW_WIDTH * 0.4,
    height: WINDOW_WIDTH * 0.4,
    borderRadius: (WINDOW_WIDTH * 0.4) / 2,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
  },
  medallionContentPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  medallionText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: {width: 1, height: 1},
    textShadowRadius: 2,
  },
  medallionDays: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: 4,
    textAlign: 'center',
    fontWeight: '500',
    textShadowColor: 'rgba(0, 0, 0, 0.3)',
    textShadowOffset: {width: 1, height: 1},
    textShadowRadius: 1,
  },
  unearnedMedallion: {
    opacity: 0.6,
  },
  lockOverlay: {
    position: 'absolute',
    width: WINDOW_WIDTH * 0.4 - 20,
    height: WINDOW_WIDTH * 0.4 - 20,
    borderRadius: (WINDOW_WIDTH * 0.4 - 20) / 2,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  earnedBadge: {
    position: 'absolute',
    bottom: 5,
    right: 5,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 2,
  },
});
