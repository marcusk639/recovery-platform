import React from 'react';
import {Modal, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import PlacesAutocomplete from './PlacesAutocomplete';
import {PlaceSelection} from './placesConfig';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSelect: (place: PlaceSelection) => void;
  title?: string;
}

/**
 * Full-screen place search: the input at the top with the suggestions under
 * it, so the keyboard never covers them. A Modal renders outside the app's
 * SafeAreaProvider, so it needs its own for the header to clear the status
 * bar.
 */
export default function PlaceSearchModal({
  visible,
  onClose,
  onSelect,
  title = 'Search Location',
}: Props) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      testID="place-search-modal">
      <SafeAreaProvider>
        <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
              testID="place-search-modal-close">
              <Icon name="close" size={24} color="#2196F3" />
            </TouchableOpacity>
          </View>
          <View style={styles.content}>
            <PlacesAutocomplete
              autoFocus
              testID="place-search-input"
              onSelect={place => {
                onSelect(place);
                onClose();
              }}
            />
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
  },
  content: {
    flex: 1,
    padding: 16,
  },
});
