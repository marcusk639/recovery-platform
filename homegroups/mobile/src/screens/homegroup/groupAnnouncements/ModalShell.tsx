import React from 'react';
import {Modal, Text, TouchableOpacity, View} from 'react-native';
import {modal} from './styles';

type Props = {
  visible: boolean;
  title: string;
  /** Called by the ✕ button and by the Android back button. */
  onClose: () => void;
  children: React.ReactNode;
};

/** A bottom-sheet modal with a title and a ✕ close button. */
export function ModalShell({visible, title, onClose, children}: Props) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}>
      <View style={modal.modalOverlay}>
        <View style={modal.modalContent}>
          <View style={modal.modalHeader}>
            <Text style={modal.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={modal.closeButton}>
              <Text style={modal.closeButtonText}>✕</Text>
            </TouchableOpacity>
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}
