import React from 'react';
import {TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

/** The header's bell: blue while unmuted, grey bell-off while muted. */
export function renderMuteHeaderButton(isMuted: boolean, onPress: () => void) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.muteButton}>
      <Icon
        name={isMuted ? 'bell-off' : 'bell'}
        size={22}
        color={isMuted ? '#9E9E9E' : '#2196F3'}
      />
    </TouchableOpacity>
  );
}
