import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import {styles} from './styles';

/** The 7th Tradition donations set-up prompt. */
export function DonationCallout({onPress}: {onPress: () => void}) {
  return (
    <TouchableOpacity
      style={styles.donationCallout}
      onPress={onPress}
      testID="donation-callout">
      <View style={styles.donationCalloutContent}>
        <Text style={styles.donationCalloutTitle}>
          Accept 7th Tradition Contributions
        </Text>
        <Text style={styles.donationCalloutBody}>
          Members can contribute to your group's 7th Tradition fund directly
          through the app. Set up takes under 2 minutes.
        </Text>
        <Text style={styles.donationCalloutCta}>Set Up Donations →</Text>
      </View>
    </TouchableOpacity>
  );
}
