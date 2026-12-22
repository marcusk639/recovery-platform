import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useModalInsets} from '../../../hooks/useModalInsets';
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
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={modal.modalOverlay}>
        <View
          style={[
            modal.modalContent,
            modalInsets.bottom > 0 && {paddingBottom: modalInsets.bottom},
          ]}>
          <View style={modal.modalHeader}>
            <Text style={modal.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={modal.closeButton}>
              <Text style={modal.closeButtonText}>✕</Text>
            </TouchableOpacity>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
