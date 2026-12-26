import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ViewMode} from './meetingFinderRules';
import {styles} from './styles';

interface Props {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
}

/** The List | Map toggle. */
export default function ViewModeToggle({viewMode, onChange}: Props) {
  return (
    <View style={styles.toggleRow}>
      <TouchableOpacity
        style={[
          styles.toggleButton,
          styles.toggleButtonLeft,
          viewMode === 'list' && styles.toggleButtonActive,
        ]}
        onPress={() => onChange('list')}
        testID="toggle-list">
        <Icon
          name="format-list-bulleted"
          size={18}
          color={viewMode === 'list' ? '#FFFFFF' : '#757575'}
        />
        <Text
          style={[
            styles.toggleText,
            viewMode === 'list' && styles.toggleTextActive,
          ]}>
          List
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[
          styles.toggleButton,
          styles.toggleButtonRight,
          viewMode === 'map' && styles.toggleButtonActive,
        ]}
        onPress={() => onChange('map')}
        testID="toggle-map">
        <Icon
          name="map-outline"
          size={18}
          color={viewMode === 'map' ? '#FFFFFF' : '#757575'}
        />
        <Text
          style={[
            styles.toggleText,
            viewMode === 'map' && styles.toggleTextActive,
          ]}>
          Map
        </Text>
      </TouchableOpacity>
    </View>
  );
}
