import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import FeatureTooltip from '../../../components/subscription/FeatureTooltip';

export function SubscriptionExpiredBanner({onPress}: {onPress: () => void}) {
  return (
    <TouchableOpacity
      style={styles.subscriptionExpiredBanner}
      onPress={onPress}
      testID="announcements-subscription-expired-banner">
      <Icon name="alert-circle-outline" size={16} color="#fff" />
      <Text style={styles.subscriptionExpiredText}>
        Subscription expired — tap to renew
      </Text>
    </TouchableOpacity>
  );
}

type AdminProps = {
  onCreate: () => void;
  /** Omitted when the admin runs no other group. */
  onPostToMultiple?: () => void;
};

export function AdminAnnouncementActions({
  onCreate,
  onPostToMultiple,
}: AdminProps) {
  return (
    <View style={styles.createButtonContainer}>
      <FeatureTooltip
        featureId="announcements_create"
        title="Premium Feature: Announcements"
        description="Send push notifications to all members instantly. Included in your subscription!">
        <TouchableOpacity
          style={styles.createButtonCentered}
          onPress={onCreate}
          testID="group-announcements-create-button">
          <Text style={styles.createButtonText}>Create Announcement</Text>
        </TouchableOpacity>
      </FeatureTooltip>

      {onPostToMultiple && (
        <TouchableOpacity
          style={styles.multiGroupButton}
          onPress={onPostToMultiple}
          testID="group-announcements-multi-group-button">
          <Icon name="account-group" size={16} color="#2196F3" />
          <Text style={styles.multiGroupButtonText}>
            Post to multiple groups
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function AskAdminButton({onPress}: {onPress: () => void}) {
  return (
    <View style={styles.createButtonContainer}>
      <TouchableOpacity
        style={styles.askAdminButton}
        onPress={onPress}
        testID="announcements-ask-admin-upgrade-button">
        <Icon name="star-circle-outline" size={16} color="#FFA000" />
        <Text style={styles.askAdminButtonText}>
          Ask admin to enable announcements
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  subscriptionExpiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#D32F2F',
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    padding: 12,
    borderRadius: 8,
    gap: 8,
  },
  subscriptionExpiredText: {
    flex: 1,
    fontSize: 13,
    color: '#fff',
    fontWeight: '600',
  },
  createButtonContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    marginBottom: 16,
  },
  createButtonCentered: {
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 14,
    paddingHorizontal: 16,
    width: '75%',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 3,
  },
  createButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  multiGroupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#2196F3',
    borderRadius: 8,
    width: '75%',
    alignSelf: 'center',
  },
  multiGroupButtonText: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 14,
    marginLeft: 6,
  },
  askAdminButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF8E1',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: '#FFE082',
  },
  askAdminButtonText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#5D4037',
  },
});
