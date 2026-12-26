import React from 'react';
import {ActivityIndicator, Switch, Text, View} from 'react-native';
import type {StepProgressDocument} from '../../../types/schema';
import {styles} from './styles';

type Props = {
  progress: StepProgressDocument;
  togglingAccess: boolean;
  allowSponsorAccess: boolean;
  onToggle: (value: boolean) => void;
};

/** Sponsor Sharing: the access switch, or how to set a sponsor first. */
const SponsorSharingCard: React.FC<Props> = ({
  progress,
  togglingAccess,
  allowSponsorAccess,
  onToggle,
}) => (
  <View style={styles.card}>
    <Text style={styles.sectionTitle}>Sponsor Sharing</Text>
    {progress.sponsorId ? (
      <View style={styles.sponsorRow}>
        <View style={styles.sponsorRowText}>
          <Text style={styles.settingLabel}>Share with your sponsor</Text>
          <Text style={styles.settingDescription}>
            Your sponsor will be able to view your step progress and notes.
          </Text>
        </View>
        {togglingAccess ? (
          <ActivityIndicator size="small" color="#2196F3" />
        ) : (
          <Switch
            value={allowSponsorAccess}
            onValueChange={onToggle}
            trackColor={{false: '#E0E0E0', true: '#90CAF9'}}
            thumbColor={allowSponsorAccess ? '#2196F3' : '#FFFFFF'}
          />
        )}
      </View>
    ) : (
      <Text style={styles.settingDescription}>
        Set a sponsor through the Sponsorship section to enable sharing.
      </Text>
    )}
  </View>
);

export default SponsorSharingCard;
