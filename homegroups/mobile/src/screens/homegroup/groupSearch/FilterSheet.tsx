import React from 'react';
import {Modal, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useModalInsets} from '../../../hooks/useModalInsets';

type SheetProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
};

/** A bottom sheet over a dimmed overlay; tapping the overlay closes it. */
export function FilterSheet({visible, title, onClose, children}: SheetProps) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}>
      <TouchableOpacity
        style={styles.modalOverlay}
        activeOpacity={1}
        onPress={onClose}>
        <View
          style={[
            styles.filterModalContainer,
            modalInsets.bottom > 0 && {
              paddingBottom: 34 + modalInsets.bottom,
            },
          ]}>
          <View style={styles.pullIndicator} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Icon name="close" size={24} color="#2196F3" />
            </TouchableOpacity>
          </View>
          {children}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

type OptionProps = {
  label: string;
  selected: boolean;
  /** Rendered before the label; the caller picks its color from `selected`. */
  icon: React.ReactNode;
  onPress: () => void;
};

/** A sheet row, highlighted with a check mark when selected. */
export function FilterOption({label, selected, icon, onPress}: OptionProps) {
  return (
    <TouchableOpacity
      style={[
        styles.typeFilterButton,
        selected && styles.typeFilterButtonActive,
      ]}
      onPress={onPress}>
      <View style={styles.typeFilterButtonContent}>
        {icon}
        <Text
          style={[
            styles.typeFilterButtonText,
            selected && styles.typeFilterButtonTextActive,
          ]}>
          {label}
        </Text>
      </View>
      {selected && (
        <Icon
          name="check"
          size={24}
          color="#FFFFFF"
          style={styles.typeFilterCheckIcon}
        />
      )}
    </TouchableOpacity>
  );
}

export const optionIconColor = (selected: boolean) =>
  selected ? '#FFFFFF' : '#2196F3';

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  filterModalContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    paddingBottom: 34,
    maxHeight: '70%',
  },
  pullIndicator: {
    width: 40,
    height: 5,
    backgroundColor: '#E0E0E0',
    borderRadius: 2.5,
    marginBottom: 16,
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
  },
  closeButton: {
    padding: 8,
  },
  typeFilterButton: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#EEEEEE',
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  typeFilterButtonActive: {
    backgroundColor: '#2196F3',
  },
  typeFilterButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  typeFilterButtonText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#212121',
    textAlign: 'center',
  },
  typeFilterButtonTextActive: {
    color: '#FFFFFF',
  },
  typeFilterCheckIcon: {
    position: 'absolute',
    right: 16,
    top: 16,
  },
});
