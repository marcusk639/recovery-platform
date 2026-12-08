import React from 'react';
import {FlatList, RefreshControl, StyleSheet, Text, View} from 'react-native';
import type {Announcement} from '../../../types';
import {AnnouncementCard} from './AnnouncementCard';

type Props = {
  announcements: Announcement[];
  isAdmin: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onDelete: (announcementId: string) => void;
};

/** The pull-to-refresh list of announcement cards, with an empty message. */
export function AnnouncementsList({
  announcements,
  isAdmin,
  refreshing,
  onRefresh,
  onDelete,
}: Props) {
  return (
    <FlatList
      data={announcements}
      renderItem={({item}) => (
        <AnnouncementCard item={item} isAdmin={isAdmin} onDelete={onDelete} />
      )}
      keyExtractor={item => item.id}
      contentContainerStyle={styles.announcementsList}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
      ListEmptyComponent={
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText} testID="announcements-empty-list">
            No announcements yet
          </Text>
        </View>
      }
      testID="group-announcements-list"
    />
  );
}

const styles = StyleSheet.create({
  announcementsList: {
    padding: 16,
  },
  emptyContainer: {
    padding: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#9E9E9E',
    marginBottom: 16,
  },
});
