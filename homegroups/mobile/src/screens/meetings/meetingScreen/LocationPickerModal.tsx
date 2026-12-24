import React from 'react';
import {Modal, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import LocationPicker from '../../../components/groups/LocationPicker';
import {modalStyles} from './modalStyles';
import type {PickedPlace} from './useMeetingLocation';

type Props = {
  visible: boolean;
  initialAddress: string | null;
  onChoose: (place: PickedPlace) => void;
  onClose: () => void;
};

/** Full-screen place search; Done and close only dismiss it. */
export function LocationPickerModal(props: Props) {
  const {visible, initialAddress, onChoose, onClose} = props;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      testID="meetings-location-picker-modal">
      <SafeAreaView style={styles.locationModalContainer}>
        <View style={modalStyles.locationModalHeader}>
          <Text style={modalStyles.locationModalTitle}>Search Location</Text>
          <TouchableOpacity
            onPress={onClose}
            style={modalStyles.closeButton}
            testID="location-picker-close-button">
            <Icon name="close" size={24} color="#757575" />
          </TouchableOpacity>
        </View>
        <View style={styles.locationModalContent}>
          <LocationPicker
            onLocationSelect={onChoose}
            initialAddress={initialAddress || ''}
            label="Search for meetings near..."
            inlineSearch
          />
          <TouchableOpacity
            style={styles.useMyLocationButton}
            onPress={onClose}
            testID="location-picker-done-button">
            <Text style={styles.useMyLocationText}>Done</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  locationModalContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  locationModalContent: {
    flex: 1,
    padding: 16,
  },
  useMyLocationButton: {
    marginTop: 16,
    padding: 16,
    backgroundColor: '#2196F3',
    borderRadius: 8,
    alignItems: 'center',
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
  },
  useMyLocationText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 16,
  },
});
