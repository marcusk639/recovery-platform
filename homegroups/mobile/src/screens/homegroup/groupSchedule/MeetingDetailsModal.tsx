import React from 'react';
import {
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useModalInsets} from '../../../hooks/useModalInsets';
import type {Meeting} from '../../../types';
import {hasCoordinates} from '../../../utils/locationUtils';
import {
  detailsLocationName,
  directionsUrl,
  formatAddress,
  formatDayAndTime,
} from './scheduleRules';

type Props = {
  meeting: Meeting | null;
  visible: boolean;
  onClose: () => void;
};

/** Bottom sheet with a template's time, place, join link and directions. */
export function MeetingDetailsModal({meeting, visible, onClose}: Props) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
      testID={`meeting-details-modal-${meeting?.id}`}>
      {meeting && (
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.detailsModalContent,
              modalInsets.bottom > 0 && {
                paddingBottom: 24 + modalInsets.bottom,
              },
            ]}
            testID={`meeting-details-modal-${meeting.id}`}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Meeting Details</Text>
              <TouchableOpacity
                onPress={onClose}
                style={styles.modalCloseButton}
                testID="meeting-details-close-button">
                <Text style={styles.closeButtonText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.detailsScrollContent}
              style={styles.meetingDetailContent}>
              <Text style={styles.detailsName}>{meeting.name}</Text>

              <View style={styles.detailsSection}>
                <Text style={styles.detailsLabel}>Time:</Text>
                <Text style={styles.detailsText}>
                  {formatDayAndTime(meeting)}
                </Text>
              </View>

              <View style={styles.detailsSection}>
                <Text style={styles.detailsLabel}>Location:</Text>
                <Text style={styles.detailsText}>
                  {detailsLocationName(meeting)}
                </Text>
                {!meeting.online && (
                  <Text style={styles.detailsSubtext}>
                    {formatAddress(meeting)}
                  </Text>
                )}
                {meeting.online && meeting.link && (
                  <TouchableOpacity
                    style={styles.linkButton}
                    onPress={() => {
                      Linking.openURL(meeting.link || '#');
                    }}
                    testID="meeting-details-join-link-button">
                    <Text style={styles.linkButtonText}>Join Meeting</Text>
                  </TouchableOpacity>
                )}
                {meeting.online && meeting.onlineNotes && (
                  <Text style={styles.detailsNotes}>{meeting.onlineNotes}</Text>
                )}
              </View>

              <View style={styles.detailsSection}>
                <Text style={styles.detailsLabel}>Type:</Text>
                <Text style={styles.detailsText}>{meeting.type}</Text>
              </View>

              {!meeting.online && hasCoordinates(meeting) && (
                <View style={styles.detailsSection}>
                  <TouchableOpacity
                    style={styles.directionsButton}
                    onPress={() => {
                      const url = directionsUrl(meeting, Platform.OS);
                      if (url) {
                        Linking.openURL(url);
                      }
                    }}>
                    <Text style={styles.directionsButtonText}>
                      Get Directions
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  detailsScrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    width: '100%',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  detailsModalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 24,
    paddingTop: 16,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
    flex: 1,
  },
  modalCloseButton: {
    padding: 8,
    marginLeft: 16,
  },
  closeButtonText: {
    fontSize: 24,
    color: '#757575',
    lineHeight: 24,
  },
  meetingDetailContent: {
    paddingBottom: 16,
  },
  detailsName: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 20,
  },
  detailsSection: {
    marginBottom: 18,
  },
  detailsLabel: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 4,
    fontWeight: '500',
  },
  detailsText: {
    fontSize: 16,
    color: '#212121',
    marginBottom: 4,
    lineHeight: 22,
  },
  detailsSubtext: {
    fontSize: 14,
    color: '#757575',
    lineHeight: 20,
  },
  detailsNotes: {
    fontSize: 14,
    color: '#616161',
    fontStyle: 'italic',
    marginTop: 8,
    lineHeight: 20,
  },
  linkButton: {
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignSelf: 'flex-start',
    marginTop: 12,
    minHeight: 44,
    justifyContent: 'center',
  },
  linkButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 15,
  },
  directionsButton: {
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignSelf: 'flex-start',
    marginTop: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  directionsButtonText: {
    color: '#1E88E5',
    fontWeight: '600',
    fontSize: 15,
  },
});
