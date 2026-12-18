import {useContext} from 'react';
import {Platform} from 'react-native';
import {HeaderHeightContext} from '@react-navigation/elements';

/**
 * Props for a screen's KeyboardAvoidingView.
 *
 * Android is edge-to-edge, so the window no longer resizes for the keyboard
 * and the view must pad itself. Its frame is measured relative to its parent,
 * so under a navigator header the offset is the header's height (0 outside
 * one). iOS keeps the offset each screen already tuned.
 */
export function useKeyboardAvoidance(iosOffset = 0): {
  behavior: 'padding';
  keyboardVerticalOffset: number;
} {
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  return {
    behavior: 'padding',
    keyboardVerticalOffset: Platform.OS === 'ios' ? iosOffset : headerHeight,
  };
}
