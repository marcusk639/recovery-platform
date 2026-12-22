import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {HomeGroup} from '../../../types';
import {formatGroupLocation} from '../../../components/groups/search';

type Props = {
  group: HomeGroup;
  joined: boolean;
  joining: boolean;
  onJoin: (group: HomeGroup) => void;
  onViewDetails: (group: HomeGroup) => void;
};

/** One search result: header with Join/Joined, location, details, link. */
export function GroupCard({
  group,
  joined,
  joining,
  onJoin,
  onViewDetails,
}: Props) {
  const locationText = formatGroupLocation(group);

  return (
    <View style={styles.groupCard}>
      <View style={styles.groupHeader}>
        <Text style={styles.groupName}>{group.name}</Text>
        {joined ? (
          <View style={styles.joinedBadge}>
            <Text style={styles.joinedBadgeText}>Joined</Text>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.joinButton}
            onPress={() => onJoin(group)}
            disabled={joining}>
            {joining ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.joinButtonText}>Join</Text>
            )}
          </TouchableOpacity>
        )}
      </View>

      {locationText && (
        <View style={styles.groupLocation}>
          <Icon name="map-marker" size={14} color="#757575" />
          <Text style={styles.groupLocationText}>{locationText}</Text>
        </View>
      )}

      <Text style={styles.groupDescription}>{group.description}</Text>

      <View style={styles.groupDetails}>
        <Text style={styles.groupDetailText}>
          <Text style={styles.groupDetailLabel}>Type: </Text>
          {group.type}
        </Text>
        <Text style={styles.groupDetailText}>
          <Text style={styles.groupDetailLabel}>Members: </Text>
          {group.memberCount}
        </Text>
        {/* Kept as-is: distanceInKm is labelled miles, and null crashes. */}
        {group.distanceInKm !== undefined && (
          <Text style={styles.groupDetailText}>
            <Text style={styles.groupDetailLabel}>Distance: </Text>
            {group.distanceInKm.toFixed(1)} miles
          </Text>
        )}
      </View>

      <TouchableOpacity
        style={styles.viewButton}
        onPress={() => onViewDetails(group)}>
        <Text style={styles.viewButtonText}>View Details</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  groupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  groupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  groupName: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    flex: 1,
    marginRight: 8,
  },
  joinButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 16,
    minWidth: 80,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  joinedBadge: {
    backgroundColor: '#E8F5E9',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  joinedBadgeText: {
    color: '#4CAF50',
    fontWeight: '600',
    fontSize: 14,
  },
  groupLocation: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  groupLocationText: {
    fontSize: 13,
    color: '#757575',
    marginLeft: 4,
  },
  groupDescription: {
    fontSize: 14,
    color: '#424242',
    marginBottom: 12,
    lineHeight: 20,
  },
  groupDetails: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  groupDetailText: {
    fontSize: 14,
    color: '#616161',
    marginBottom: 4,
  },
  groupDetailLabel: {
    fontWeight: '600',
    color: '#424242',
  },
  viewButton: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#2196F3',
    borderRadius: 8,
    alignItems: 'center',
  },
  viewButtonText: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 14,
  },
});
