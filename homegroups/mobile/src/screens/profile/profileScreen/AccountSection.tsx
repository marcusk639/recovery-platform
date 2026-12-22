import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {styles as shared} from './styles';

/** Sign out, then the app version and policy links. */
export function AccountSection({onSignOut}: {onSignOut: () => void}) {
  return (
    <>
      <View style={shared.section}>
        <Text style={shared.sectionTitle}>Account</Text>
        <TouchableOpacity
          style={[styles.accountAction, styles.signOutAction]}
          onPress={onSignOut}
          testID="profile-sign-out-button">
          <Text style={styles.signOutText}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      <View style={shared.section}>
        <Text style={styles.appInfo}>Homegroups v1.0.0</Text>
        {/* The policy links have never had a destination. */}
        <View style={styles.linksContainer}>
          <TouchableOpacity>
            <Text style={styles.link}>Privacy Policy</Text>
          </TouchableOpacity>
          <Text style={styles.linkSeparator}>•</Text>
          <TouchableOpacity>
            <Text style={styles.link}>Terms of Service</Text>
          </TouchableOpacity>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  accountAction: {
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  signOutAction: {
    borderBottomWidth: 0,
  },
  signOutText: {
    fontSize: 16,
    color: '#F44336',
    fontWeight: '500',
  },
  appInfo: {
    fontSize: 14,
    color: '#9E9E9E',
    textAlign: 'center',
    marginBottom: 8,
  },
  linksContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  link: {
    fontSize: 14,
    color: '#2196F3',
  },
  linkSeparator: {
    fontSize: 14,
    color: '#9E9E9E',
    marginHorizontal: 8,
  },
});
