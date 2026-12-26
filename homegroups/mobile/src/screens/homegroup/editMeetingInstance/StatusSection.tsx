import React from 'react';
import {View, Text, TextInput, Switch} from 'react-native';
import {InstanceForm} from './editMeetingInstanceRules';
import {styles} from './styles';

type Props = {
  form: InstanceForm;
  setField: <K extends keyof InstanceForm>(
    key: K,
    value: InstanceForm[K],
  ) => void;
};

/** The Cancel and Public switches and the special notice. */
const StatusSection: React.FC<Props> = ({form, setField}) => (
  <>
    <Text style={styles.sectionTitle}>Status</Text>
    <View style={styles.switchRow}>
      <Text style={styles.label}>Cancel This Meeting</Text>
      <Switch
        value={form.isCancelled}
        onValueChange={value => setField('isCancelled', value)}
      />
    </View>

    <View style={styles.switchRow}>
      <View style={styles.switchLabelContainer}>
        <Text style={styles.label}>Make This Meeting Public</Text>
        <Text style={styles.switchSubLabel}>
          Visible to users outside your group
        </Text>
      </View>
      <Switch
        value={form.isPublic}
        onValueChange={value => setField('isPublic', value)}
      />
    </View>

    <Text style={styles.label}>Special Notice</Text>
    <TextInput
      style={[styles.input, styles.textArea]}
      value={form.instanceNotice}
      onChangeText={text => setField('instanceNotice', text)}
      placeholder="Any special notes for this meeting instance"
      multiline
      numberOfLines={3}
    />
  </>
);

export default StatusSection;
