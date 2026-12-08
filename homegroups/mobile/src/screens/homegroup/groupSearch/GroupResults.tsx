import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type {HomeGroup} from '../../../types';
import {GroupCard} from './GroupCard';
import {isJoined} from './searchRules';
import {retryStyles} from './retryStyles';

type Props = {
  isLoading: boolean;
  groups: HomeGroup[];
  joinedGroupIds: string[];
  joining: string | null;
  onJoin: (group: HomeGroup) => void;
  onViewDetails: (group: HomeGroup) => void;
  emptyMessage: string;
  /** Retry shows on any load error, even before there is a location. */
  showRetry: boolean;
  onRetry: () => void;
};

/** The full-screen spinner while loading, else the result list. */
export function GroupResults(props: Props) {
  if (props.isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
      </View>
    );
  }

  return (
    <FlatList
      data={props.groups}
      renderItem={({item}) => (
        <GroupCard
          group={item}
          joined={isJoined(props.joinedGroupIds, item.id)}
          joining={props.joining === item.id}
          onJoin={props.onJoin}
          onViewDetails={props.onViewDetails}
        />
      )}
      keyExtractor={item => item.id!}
      contentContainerStyle={styles.groupList}
      ListEmptyComponent={
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>{props.emptyMessage}</Text>
          {props.showRetry && (
            <TouchableOpacity
              style={retryStyles.retryButton}
              onPress={props.onRetry}>
              <Text style={retryStyles.retryButtonText}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  groupList: {
    padding: 16,
  },
  emptyContainer: {
    padding: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#9E9E9E',
    textAlign: 'center',
  },
});
