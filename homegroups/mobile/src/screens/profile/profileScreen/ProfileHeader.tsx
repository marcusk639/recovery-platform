import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import UserImage from '../../../components/UserImage';
import {calculateSobrietyTime} from './profileRules';
import {styles as shared} from './styles';

type Props = {
  userData: {
    photoURL: string | null;
    displayName: string | null;
    email: string | null;
    sobrietyStartDate: string | null;
  } | null;
  uploadingPhoto: boolean;
  onChoosePhoto: () => void;
};

/** Photo with its change button, name, email and sober time. */
export function ProfileHeader({
  userData,
  uploadingPhoto,
  onChoosePhoto,
}: Props) {
  return (
    <View style={shared.section}>
      <View style={styles.profileHeader}>
        <View style={styles.avatarSection}>
          <View style={styles.avatarContainer}>
            <UserImage
              photoUrl={userData?.photoURL}
              displayName={userData?.displayName}
              style={styles.avatarImage}
            />
          </View>
          <TouchableOpacity
            style={styles.photoEditButton}
            onPress={onChoosePhoto}
            disabled={uploadingPhoto}>
            {uploadingPhoto ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.photoEditButtonText}>
                {userData?.photoURL ? 'Change Photo' : 'Add Photo'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.profileInfo}>
          <Text style={styles.displayName} testID="profile-display-name">
            {userData?.displayName || 'User'}
          </Text>
          <Text style={styles.email} testID="profile-email">
            {userData?.email || 'No email'}
          </Text>
          {userData?.sobrietyStartDate && (
            <View style={styles.sobrietyContainer}>
              <Text style={styles.sobrietyLabel}>Sober Time:</Text>
              <Text style={styles.sobrietyTime}>
                {calculateSobrietyTime(userData.sobrietyStartDate)}
              </Text>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  profileHeader: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  avatarSection: {
    alignItems: 'center',
    marginRight: 16,
  },
  avatarContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    overflow: 'hidden',
  },
  avatarImage: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  photoEditButton: {
    backgroundColor: '#E3F2FD',
    borderRadius: 16,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  photoEditButtonText: {
    color: '#2196F3',
    fontSize: 12,
    fontWeight: '600',
  },
  profileInfo: {
    flex: 1,
    justifyContent: 'flex-start',
    paddingTop: 4,
  },
  displayName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 4,
  },
  email: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 8,
  },
  sobrietyContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sobrietyLabel: {
    fontSize: 14,
    color: '#757575',
    marginRight: 4,
  },
  sobrietyTime: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2196F3',
  },
});
