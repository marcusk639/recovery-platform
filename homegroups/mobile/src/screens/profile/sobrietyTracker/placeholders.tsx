/**
 * Stand-ins for animation libraries the app does not install. In a real
 * implementation these would be:
 *   import * as Animatable from 'react-native-animatable';
 *   import LottieView from 'lottie-react-native';
 *   import LinearGradient from 'react-native-linear-gradient';
 * Each accepts that library's props and ignores the ones it cannot honour.
 */
import React from 'react';
import {Animated, StyleSheet, Text, View} from 'react-native';
import type {StyleProp, ViewStyle} from 'react-native';

type PlaceholderProps = {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  [libraryProp: string]: unknown;
};

/** For Animatable.View: renders its children, without the animation. */
export const AnimatedView = ({children, style}: PlaceholderProps) => (
  <Animated.View style={style}>{children}</Animated.View>
);

/** For LottieView: a caption in place of the animation. */
export const LottieViewFallback = ({style}: PlaceholderProps) => (
  <View style={[style, styles.lottie]}>
    <Text style={styles.lottieText}>🎉 Celebration Animation 🎉</Text>
  </View>
);

/** For LinearGradient: a flat fill in place of the gradient. */
export const GradientFallback = ({style, children}: PlaceholderProps) => (
  <View style={[style, styles.gradient]}>{children}</View>
);

const styles = StyleSheet.create({
  lottie: {backgroundColor: 'transparent'},
  lottieText: {color: '#FFD700', textAlign: 'center', marginTop: 20},
  gradient: {backgroundColor: '#2196F3'},
});
