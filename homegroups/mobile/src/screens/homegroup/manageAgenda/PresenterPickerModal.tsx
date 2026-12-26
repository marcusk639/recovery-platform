import React from 'react';
import {View, Text, FlatList, TouchableOpacity, Modal} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import {useModalInsets} from '../../../hooks/useModalInsets';
import type {GroupMemberEntity} from '../../../store/slices/membersSlice';
import {styles} from './styles';

type Props = {
  visible: boolean;
  members: GroupMemberEntity[];
  /** The selected presenter's userId (or member document id). */
  presenter: string;
  onSelect: (presenterId: string) => void;
  onClose: () => void;
};

/** The bottom sheet listing the group's members to pick a presenter. */
export function PresenterPickerModal({
  visible,
  members,
  presenter,
  onSelect,
  onClose,
}: Props) {
  const modalInsets = useModalInsets();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            modalInsets.bottom > 0 && {
              paddingBottom: 0 + modalInsets.bottom,
            },
          ]}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Presenter</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Icon name="close" size={24} color="#757575" />
            </TouchableOpacity>
          </View>
          <FlatList
            data={members}
            keyExtractor={item => item.id}
            renderItem={({item}) => (
              <TouchableOpacity
                style={styles.memberItem}
                onPress={() => {
                  onSelect(item.userId || item.id);
                  onClose();
                }}>
                <Icon name="account" size={24} color="#757575" />
                <Text style={styles.memberName}>{item.name}</Text>
                {(item.userId === presenter || item.id === presenter) && (
                  <Icon name="check" size={24} color="#4CAF50" />
                )}
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <Text style={styles.emptyListText}>No members found</Text>
            }
          />
        </View>
      </View>
    </Modal>
  );
}
