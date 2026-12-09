import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {onDismiss: () => void; onAccept: () => void};

/** Shown after onboarding to a user who said they want to run this group. */
export function ClaimSetupBanner({onDismiss, onAccept}: Props) {
  return (
    <View style={styles.banner}>
      <View style={styles.content}>
        <Icon name="shield-account" size={24} color="#4CAF50" />
        <View style={styles.text}>
          <Text style={styles.title}>Complete Your Setup</Text>
          <Text style={styles.description}>
            Finish claiming this group to manage it
          </Text>
        </View>
      </View>
      <View style={styles.buttons}>
        <TouchableOpacity
          style={styles.dismiss}
          onPress={onDismiss}
          testID="claim-banner-dismiss">
          <Text style={styles.dismissText}>Later</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.action}
          onPress={onAccept}
          testID="claim-banner-action">
          <Text style={styles.actionText}>Complete Setup</Text>
          <Icon name="arrow-right" size={16} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#E8F5E9',
    borderBottomWidth: 1,
    borderBottomColor: '#C8E6C9',
    padding: 16,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  text: {
    marginLeft: 12,
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E7D32',
    marginBottom: 2,
  },
  description: {
    fontSize: 14,
    color: '#558B2F',
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 12,
  },
  dismiss: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  dismissText: {
    fontSize: 14,
    color: '#558B2F',
    fontWeight: '500',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4CAF50',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    gap: 6,
  },
  actionText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
