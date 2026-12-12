import React from 'react';
import {Switch, Text, View} from 'react-native';
import {Input} from '../../../components/common/Input';
import LocationPicker from '../../../components/groups/LocationPicker';
import type {FormErrors} from './createGroupRules';
import {groupAddressText} from './locationRules';
import {styles} from './styles';
import type {GroupLocationState} from './useGroupLocationForm';

type Props = {place: GroupLocationState; errors: FormErrors};

/** Step 3: an optional custom group location, then the referral code. */
const GroupLocationStep: React.FC<Props> = ({place, errors}) => {
  const {useCustomGroupLocation, groupLocation} = place;
  return (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Group Location</Text>

      <View style={styles.switchContainer}>
        <Text style={styles.switchLabel}>Set specific group location</Text>
        <Switch
          value={useCustomGroupLocation}
          onValueChange={place.setUseCustomGroupLocation}
          trackColor={{false: '#E0E0E0', true: '#90CAF9'}}
          thumbColor={useCustomGroupLocation ? '#2196F3' : '#FFFFFF'}
        />
      </View>

      <Text style={styles.helperText}>
        {useCustomGroupLocation
          ? 'Specify a location for the group'
          : 'If not specified, the location of the first meeting will be used as the group location'}
      </Text>

      {useCustomGroupLocation && (
        <>
          {errors.groupLocation ? (
            <Text style={styles.errorText}>{errors.groupLocation}</Text>
          ) : null}

          <Input
            label="Location Name"
            value={groupLocation.locationName}
            onChangeText={place.setLocationName}
            placeholder="Enter location name"
          />

          <LocationPicker
            label="Group Address"
            initialAddress={groupAddressText(groupLocation)}
            onLocationSelect={place.selectGroupPlace}
          />
        </>
      )}

      <View style={styles.stepDescription}>
        <Text style={styles.stepDescriptionText}>
          This will be the central location for your group and will be used for
          member searches and group discovery.
        </Text>
      </View>

      <View style={styles.referralSection}>
        <Text style={styles.referralLabel}>Referral Code (optional)</Text>
        <Text style={styles.referralHelper}>
          Have a referral code from another group admin? Enter it here.
        </Text>
        <Input
          label=""
          value={place.referralCode}
          onChangeText={place.setReferralCode}
          placeholder="e.g. JOHN2024"
          autoCapitalize="characters"
        />
      </View>
    </View>
  );
};

export default GroupLocationStep;
