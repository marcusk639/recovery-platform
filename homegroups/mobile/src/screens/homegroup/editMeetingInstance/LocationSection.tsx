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

/** The Online switch, then the online link and notes or the address fields. */
const LocationSection: React.FC<Props> = ({form, setField}) => {
  const {isOnline, link, onlineNotes, locationName, address, city, state, zip} =
    form;
  return (
    <>
      <Text style={styles.sectionTitle}>Location</Text>
      <View style={styles.switchRow}>
        <Text style={styles.label}>Online Meeting</Text>
        <Switch
          value={isOnline}
          onValueChange={value => setField('isOnline', value)}
        />
      </View>

      {isOnline ? (
        <>
          <Text style={styles.label}>Meeting Link</Text>
          <TextInput
            style={styles.input}
            value={link}
            onChangeText={text => setField('link', text)}
            placeholder="https://..."
            autoCapitalize="none"
            keyboardType="url"
          />
          <Text style={styles.label}>Online Notes</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            value={onlineNotes}
            onChangeText={text => setField('onlineNotes', text)}
            placeholder="Additional information for online meeting"
            multiline
            numberOfLines={3}
          />
        </>
      ) : (
        <>
          <Text style={styles.label}>Location Name</Text>
          <TextInput
            style={styles.input}
            value={locationName}
            onChangeText={text => setField('locationName', text)}
            placeholder="Building name, room number, etc."
          />
          <Text style={styles.label}>Address</Text>
          <TextInput
            style={styles.input}
            value={address}
            onChangeText={text => setField('address', text)}
            placeholder="Street address"
          />
          <View style={styles.row}>
            <View style={styles.halfWidth}>
              <Text style={styles.label}>City</Text>
              <TextInput
                style={styles.input}
                value={city}
                onChangeText={text => setField('city', text)}
                placeholder="City"
              />
            </View>
            <View style={styles.halfWidth}>
              <Text style={styles.label}>State</Text>
              <TextInput
                style={styles.input}
                value={state}
                onChangeText={text => setField('state', text)}
                placeholder="State"
                maxLength={2}
                autoCapitalize="characters"
              />
            </View>
          </View>
          <Text style={styles.label}>ZIP Code</Text>
          <TextInput
            style={styles.input}
            value={zip}
            onChangeText={text => setField('zip', text)}
            placeholder="ZIP"
            keyboardType="numeric"
            maxLength={10}
          />
        </>
      )}
    </>
  );
};

export default LocationSection;
