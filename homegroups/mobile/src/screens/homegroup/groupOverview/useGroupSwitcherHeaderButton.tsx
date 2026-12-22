import React, {useEffect} from 'react';
import {StyleSheet, TouchableOpacity} from 'react-native';
import type {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {GroupStackParamList} from '../../../types/navigation';

const HIT_SLOP = {top: 8, bottom: 8, left: 8, right: 8};

/** Puts a "switch group" button in the stack header. */
export function useGroupSwitcherHeaderButton(
  navigation: StackNavigationProp<GroupStackParamList>,
  onPress: () => void,
) {
  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={onPress}
          style={styles.button}
          testID="group-switcher-header-button"
          hitSlop={HIT_SLOP}>
          <Icon name="swap-horizontal" size={24} color="#2196F3" />
        </TouchableOpacity>
      ),
    });
  }, [navigation, onPress]);
}

const styles = StyleSheet.create({
  button: {
    marginRight: 12,
    padding: 4,
  },
});
