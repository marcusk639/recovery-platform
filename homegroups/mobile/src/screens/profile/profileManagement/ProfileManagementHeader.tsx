import React from 'react';
import {
  ActivityIndicator,
  Image,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {styles} from './styles';

export function ProfileManagementHeader({onBack}: {onBack: () => void}) {
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} style={styles.backButton}>
        <Text style={styles.backButtonText}>←</Text>
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Edit Profile</Text>
      <View style={styles.placeholderView} />
    </View>
  );
}

type PhotoSectionProps = {
  /** The form's copy of the photo URL, set from the store. */
  photoURL: string;
  /** The stored name, for the initial shown without a photo. */
  displayName?: string | null;
  uploading: boolean;
  loading: boolean;
  onChoose: () => void;
};

export function ProfilePhotoSection({
  photoURL,
  displayName,
  uploading,
  loading,
  onChoose,
}: PhotoSectionProps) {
  return (
    <View style={styles.photoSection}>
      <View style={styles.photoContainer}>
        {photoURL ? (
          <Image source={{uri: photoURL}} style={styles.profilePhoto} />
        ) : (
          <View style={styles.profileInitials}>
            <Text style={styles.initialsText}>
              {displayName?.charAt(0).toUpperCase() || 'U'}
            </Text>
          </View>
        )}
        <TouchableOpacity
          style={styles.changePhotoButton}
          onPress={onChoose}
          disabled={uploading || loading}>
          {uploading ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.changePhotoText}>
              {photoURL ? 'Change Photo' : 'Add Photo'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}
