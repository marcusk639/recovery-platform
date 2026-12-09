import React from 'react';
import {ActivityIndicator, Switch, Text, View} from 'react-native';
import {styles} from './styles';

type Props = {
  label: string;
  description: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  /** Blue thumb when true. Not always the same as `value`. */
  thumbOn: boolean | undefined;
  /** Shows a spinner in place of the switch. */
  saving?: boolean;
};

/** A settings row: label and description beside a switch. */
export function SettingSwitchRow(props: Props) {
  return (
    <View style={styles.settingItem}>
      <View style={styles.settingInfo}>
        <Text style={styles.settingLabel}>{props.label}</Text>
        <Text style={styles.settingDescription}>{props.description}</Text>
      </View>
      {props.saving ? (
        <ActivityIndicator size="small" color="#2196F3" />
      ) : (
        <Switch
          value={props.value}
          onValueChange={props.onValueChange}
          trackColor={{false: '#E0E0E0', true: '#90CAF9'}}
          thumbColor={props.thumbOn ? '#2196F3' : '#FFFFFF'}
        />
      )}
    </View>
  );
}
