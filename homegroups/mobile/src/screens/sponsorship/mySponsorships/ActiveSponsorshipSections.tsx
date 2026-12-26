import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import UserImage from '../../../components/UserImage';
import {
  formatSponsorshipDate,
  SponsorshipRelationship,
} from './mySponsorshipsRules';
import {styles} from './styles';

type CardProps = {
  sponsorship: SponsorshipRelationship;
  photoUrl?: string;
  name: string;
  onMessage: () => void;
  onEnd: () => void;
};

/** One active sponsorship: the other person, since when, Message and End. */
function SponsorshipCard({
  sponsorship,
  photoUrl,
  name,
  onMessage,
  onEnd,
}: CardProps) {
  return (
    <View style={styles.sponsorshipCard}>
      <View style={styles.sponsorshipHeader}>
        <UserImage
          photoUrl={photoUrl}
          displayName={name}
          style={styles.sponsorshipAvatar}
        />
        <View style={styles.sponsorshipInfo}>
          <Text style={styles.sponsorshipName}>{name}</Text>
          <Text style={styles.sponsorshipDate}>
            Since {formatSponsorshipDate(sponsorship.startDate)}
          </Text>
        </View>
      </View>

      <View style={styles.sponsorshipActions}>
        <TouchableOpacity style={styles.chatButton} onPress={onMessage}>
          <Icon name="message-text" size={18} color="#2196F3" />
          <Text style={styles.chatButtonText}>Message</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.endButton} onPress={onEnd}>
          <Icon name="account-remove" size={18} color="#F44336" />
          <Text style={styles.endButtonText}>End</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

type SectionProps = {
  sponsorships: SponsorshipRelationship[];
  onMessage: (sponsorship: SponsorshipRelationship) => void;
  onEnd: (sponsorship: SponsorshipRelationship, isAsSponsor: boolean) => void;
};

/** My Sponsor (I'm the sponsee). */
export function MySponsorSection({
  sponsorships,
  onMessage,
  onEnd,
}: SectionProps) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="account-supervisor" size={24} color="#4CAF50" />
        <Text style={styles.sectionTitle}>My Sponsor</Text>
      </View>

      {sponsorships.map(sponsorship => (
        <SponsorshipCard
          key={sponsorship.id}
          sponsorship={sponsorship}
          photoUrl={sponsorship.sponsorPhotoURL}
          name={sponsorship.sponsorName}
          onMessage={() => onMessage(sponsorship)}
          onEnd={() => onEnd(sponsorship, false)}
        />
      ))}
    </View>
  );
}

/** My Sponsees (I'm the sponsor). */
export function MySponseesSection({
  sponsorships,
  onMessage,
  onEnd,
}: SectionProps) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="account-group" size={24} color="#2196F3" />
        <Text style={styles.sectionTitle}>
          My Sponsees ({sponsorships.length})
        </Text>
      </View>

      {sponsorships.map(sponsorship => (
        <SponsorshipCard
          key={sponsorship.id}
          sponsorship={sponsorship}
          photoUrl={sponsorship.sponseePhotoURL}
          name={sponsorship.sponseeName}
          onMessage={() => onMessage(sponsorship)}
          onEnd={() => onEnd(sponsorship, true)}
        />
      ))}
    </View>
  );
}
