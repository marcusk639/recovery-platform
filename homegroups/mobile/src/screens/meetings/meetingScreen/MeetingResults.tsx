import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Location, Meeting} from '../../../types';
import {MeetingCard} from './MeetingCard';
import {emptySubtext, meetingKey} from './meetingScreenRules';

type Props = {
  meetings: Meeting[];
  /** A first search with nothing to show yet: the loader replaces the list. */
  showLoader: boolean;
  loadingSubtext: string;
  isSearching: boolean;
  error: unknown;
  from: Location | null;
  refreshing: boolean;
  onRefresh: () => void;
  onReset: () => void;
  onOpenMeeting: (meeting: Meeting) => void;
};

function EmptyResults({error, isSearching, onReset}: Props) {
  return (
    <View style={styles.emptyContainer}>
      <Icon
        name="calendar-search"
        size={64}
        color="#BDBDBD"
        style={styles.emptyIcon}
      />
      <Text style={styles.emptyText}>No Meetings Found</Text>
      <Text style={styles.emptySubtext}>
        {emptySubtext(error, isSearching)}
      </Text>
      {!isSearching && (
        <TouchableOpacity style={styles.resetEmptyButton} onPress={onReset}>
          <Text style={styles.resetEmptyButtonText}>Reset Search</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function MeetingResults(props: Props) {
  if (props.showLoader) {
    return (
      <View style={styles.loaderContainer} testID="meetings-loader">
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Finding meetings...</Text>
        <Text style={styles.loadingSubtext}>{props.loadingSubtext}</Text>
      </View>
    );
  }
  return (
    <FlatList
      data={props.meetings}
      renderItem={({item}) => (
        <MeetingCard
          meeting={item}
          from={props.from}
          onPress={props.onOpenMeeting}
        />
      )}
      keyExtractor={meetingKey}
      contentContainerStyle={styles.meetingsList}
      refreshControl={
        <RefreshControl
          refreshing={props.refreshing}
          onRefresh={props.onRefresh}
        />
      }
      ListEmptyComponent={<EmptyResults {...props} />}
      testID="meetings-list"
    />
  );
}

const styles = StyleSheet.create({
  loaderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    fontWeight: '600',
    color: '#2196F3',
  },
  loadingSubtext: {
    marginTop: 8,
    fontSize: 14,
    color: '#757575',
    textAlign: 'center',
  },
  meetingsList: {
    padding: 16,
    paddingTop: 8,
  },
  emptyContainer: {
    flexGrow: 1,
    padding: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 40,
  },
  emptyIcon: {
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#757575',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9E9E9E',
    textAlign: 'center',
    marginBottom: 24,
  },
  resetEmptyButton: {
    backgroundColor: '#E3F2FD',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  resetEmptyButtonText: {
    color: '#1976D2',
    fontWeight: '600',
    fontSize: 15,
  },
});
