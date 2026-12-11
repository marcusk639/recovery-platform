import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {GroupMilestone} from '../../../store/slices/membersSlice';
import {formatShortDate} from './groupOverviewRules';
import {shared} from './styles';

type AnnouncementPreview = {
  id: string;
  title: string;
  content: string;
  authorName: string;
  createdAt: Date;
};

const ANNOUNCEMENT_PREVIEW_COUNT = 2;

export function AnnouncementsPreviewSection({
  announcements,
  onSeeAll,
}: {
  announcements: AnnouncementPreview[];
  onSeeAll: () => void;
}) {
  return (
    <View style={shared.section} testID="group-announcements-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Announcements</Text>
        <TouchableOpacity
          onPress={onSeeAll}
          testID="group-overview-view-announcements-button">
          <Text style={shared.seeAllText}>See All</Text>
        </TouchableOpacity>
      </View>
      {announcements.length > 0 ? (
        announcements.slice(0, ANNOUNCEMENT_PREVIEW_COUNT).map(a => (
          <View
            key={a.id}
            style={styles.card}
            testID={`group-overview-announcement-${a.id}`}>
            <Text style={styles.announcementTitle}>{a.title}</Text>
            <Text style={styles.announcementMessage} numberOfLines={2}>
              {a.content}
            </Text>
            <Text style={styles.meta}>
              Posted by {a.authorName} on {formatShortDate(a.createdAt)}
            </Text>
          </View>
        ))
      ) : (
        <Text
          style={shared.emptyStateText}
          testID="group-overview-no-announcements">
          No announcements
        </Text>
      )}
    </View>
  );
}

export function CelebrationsSection({
  celebrations,
}: {
  celebrations: GroupMilestone[];
}) {
  return (
    <View style={shared.section} testID="group-celebrations-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Upcoming Celebrations</Text>
      </View>
      {celebrations.length > 0 ? (
        celebrations.map((c, index) => (
          <View
            key={`${c.memberId}-${c.years}`}
            style={[styles.card, styles.celebration]}
            testID={`group-overview-celebration-${index}`}>
            <View style={styles.celebrationIcon}>
              <Text style={styles.celebrationEmoji}>🎉</Text>
            </View>
            <View style={styles.celebrationInfo}>
              <Text style={styles.celebrationName}>
                {c.memberName} - {c.years} {c.years === 1 ? 'Year' : 'Years'}
              </Text>
              <Text style={styles.celebrationDate}>
                {formatShortDate(c.date)}
              </Text>
            </View>
          </View>
        ))
      ) : (
        <Text
          style={shared.emptyStateText}
          testID="group-overview-no-celebrations">
          No upcoming celebrations
        </Text>
      )}
    </View>
  );
}

type Sponsorship = {
  sponsorName: string;
  startDate: string | number | Date;
};

export function SponsorSection({
  sponsorship,
  onChat,
}: {
  sponsorship: Sponsorship;
  onChat: () => void;
}) {
  return (
    <View style={shared.section} testID="group-sponsor-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Your Sponsor</Text>
      </View>
      <View style={styles.sponsor}>
        <Text style={styles.sponsorName}>{sponsorship.sponsorName}</Text>
        <Text style={styles.sponsorStatus}>
          Active since {new Date(sponsorship.startDate).toLocaleDateString()}
        </Text>
        <TouchableOpacity style={styles.chatButton} onPress={onChat}>
          <Icon name="message-text" size={20} color="#2196F3" />
          <Text style={styles.chatButtonText}>Chat with Sponsor</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 12,
    backgroundColor: '#F9F9F9',
    borderRadius: 8,
    marginBottom: 12,
  },
  announcementTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 8,
  },
  announcementMessage: {
    fontSize: 14,
    color: '#424242',
    marginBottom: 8,
    lineHeight: 20,
  },
  meta: {
    fontSize: 12,
    color: '#9E9E9E',
  },
  celebration: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  celebrationIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E3F2FD',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  celebrationEmoji: {
    fontSize: 20,
  },
  celebrationInfo: {
    flex: 1,
  },
  celebrationName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  celebrationDate: {
    fontSize: 14,
    color: '#757575',
  },
  sponsor: {
    padding: 16,
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
  },
  sponsorName: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  sponsorStatus: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 12,
  },
  chatButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  chatButtonText: {
    color: '#2196F3',
    fontWeight: '600',
    marginLeft: 8,
  },
});
