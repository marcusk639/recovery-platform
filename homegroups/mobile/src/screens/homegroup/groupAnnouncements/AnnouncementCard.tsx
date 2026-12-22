import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Announcement} from '../../../types';
import {formatPostedDate} from './announcementRules';

type Props = {
  item: Announcement;
  /** Admins see a delete button and the read count. */
  isAdmin: boolean;
  onDelete: (announcementId: string) => void;
};

export function AnnouncementCard({item, isAdmin, onDelete}: Props) {
  return (
    <View
      style={styles.announcementCard}
      testID={`announcement-card-${item.id}`}>
      <View style={styles.cardHeader}>
        <Text style={styles.announcementTitle}>{item.title}</Text>
        {isAdmin && (
          <TouchableOpacity
            onPress={() => onDelete(item.id)}
            style={styles.deleteButton}
            testID={`announcement-delete-button-${item.id}`}>
            <Icon name="delete-outline" size={20} color="#F44336" />
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.badgeRow}>
        {item.isPinned && (
          <View style={styles.pinnedBadge}>
            <Text style={styles.pinnedText}>📌 Pinned</Text>
          </View>
        )}
        {item.status === 'scheduled' && (
          <View style={styles.scheduledBadge}>
            <Text style={styles.scheduledBadgeText}>
              🕐 {item.scheduledFor?.toLocaleDateString() ?? 'Pending'}
            </Text>
          </View>
        )}
      </View>
      <Text style={styles.announcementContent} numberOfLines={3}>
        {item.content}
      </Text>
      <View style={styles.announcementFooter}>
        <Text style={styles.announcementMeta}>
          Posted by {item.authorName} on {formatPostedDate(item.createdAt)}
        </Text>
        {isAdmin && (
          <View style={styles.readCountContainer}>
            <Icon name="eye-outline" size={14} color="#9E9E9E" />
            <Text style={styles.readCountText}>{item.readCount ?? 0} read</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  announcementCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  announcementTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 8,
  },
  deleteButton: {
    padding: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  pinnedBadge: {
    marginRight: 6,
  },
  pinnedText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FF9800',
  },
  scheduledBadge: {
    backgroundColor: '#FFF3CD',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 6,
  },
  scheduledBadgeText: {
    fontSize: 11,
    color: '#856404',
  },
  announcementContent: {
    fontSize: 14,
    color: '#424242',
    marginBottom: 12,
    lineHeight: 20,
  },
  announcementFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  announcementMeta: {
    fontSize: 12,
    color: '#9E9E9E',
  },
  readCountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  readCountText: {
    fontSize: 12,
    color: '#9E9E9E',
  },
});
