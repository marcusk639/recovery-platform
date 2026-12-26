import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import {formatDistanceToNow} from 'date-fns';
import UserImage from '../../../components/UserImage';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {SponsorListItem, SponsorViewMode} from './groupSponsorsRules';
import {styles} from './styles';

type Props = {
  member: SponsorListItem;
  viewMode: SponsorViewMode;
  hasActiveSponsor: boolean;
  onRequest: (member: SponsorListItem) => void;
};

/** One sponsor: photo, name, sobriety time, bio, requirements, Request. */
export default function SponsorCard({
  member,
  viewMode,
  hasActiveSponsor,
  onRequest,
}: Props) {
  const showSobriety =
    member.showSobrietyDate !== false && member.sobrietyDate;
  const sobrietyDuration =
    showSobriety &&
    formatDistanceToNow(new Date(member.sobrietyDate!), {
      addSuffix: false,
    });

  return (
    <View style={styles.sponsorCard}>
      <View style={styles.sponsorHeader}>
        <UserImage
          photoUrl={member.photoUrl}
          displayName={member.name}
          style={styles.profileImage}
        />
        <View style={styles.sponsorInfo}>
          <Text style={styles.sponsorName}>{member.name}</Text>
          {showSobriety && sobrietyDuration && (
            <Text style={styles.sobrietyText}>
              Sober for {sobrietyDuration}
            </Text>
          )}
          {/* Show which group this sponsor is from in cross-group mode */}
          {viewMode === 'my_groups' && member._groupName && (
            <View style={styles.groupBadge}>
              <Icon name="account-group" size={12} color="#1565C0" />
              <Text style={styles.groupBadgeText}>{member._groupName}</Text>
            </View>
          )}
        </View>
      </View>

      {member.sponsorSettings?.bio && (
        <View style={styles.bioSection}>
          <Text style={styles.sectionTitle}>About</Text>
          <Text style={styles.bioText}>{member.sponsorSettings.bio}</Text>
        </View>
      )}

      {member.sponsorSettings?.requirements &&
        member.sponsorSettings.requirements.length > 0 && (
          <View style={styles.requirementsSection}>
            <Text style={styles.sectionTitle}>Requirements</Text>
            {member.sponsorSettings.requirements.map((req, index) => (
              <Text key={index} style={styles.requirementText}>
                • {req}
              </Text>
            ))}
          </View>
        )}

      <TouchableOpacity
        style={[
          styles.requestButton,
          hasActiveSponsor && styles.requestButtonDisabled,
        ]}
        onPress={() => onRequest(member)}
        disabled={hasActiveSponsor}>
        <Icon
          name="hand-heart"
          size={20}
          color={hasActiveSponsor ? '#9E9E9E' : '#FFFFFF'}
        />
        <Text
          style={[
            styles.requestButtonText,
            hasActiveSponsor && styles.requestButtonTextDisabled,
          ]}>
          {hasActiveSponsor ? 'Already Have a Sponsor' : 'Request as Sponsor'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}
