import React from 'react';
import {Modal, Text, TouchableOpacity, View} from 'react-native';
import {useModalInsets} from '../../../hooks/useModalInsets';
import type {Location, Meeting} from '../../../types';
import {detailsStyles as styles} from './detailsStyles';
import {MeetingDetailsBody} from './MeetingDetailsBody';
import {modalStyles} from './modalStyles';

type Props = {
  meeting: Meeting | null;
  visible: boolean;
  group: {name?: string} | null | undefined;
  from: Location | null;
  onClose: () => void;
  onCreateGroup: (meeting: Meeting) => void;
};

export function MeetingDetailsModal(props: Props) {
  const {meeting, visible, onClose} = props;
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
      testID={`meeting-details-modal-${meeting?.id}`}>
      {meeting && (
        <View style={modalStyles.modalOverlay}>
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

            <MeetingDetailsBody
              meeting={meeting}
              group={props.group}
              from={props.from}
              onCreateGroup={props.onCreateGroup}
            />

            <View style={styles.detailsFooter} />
          </View>
        </View>
      )}
    </Modal>
  );
}
