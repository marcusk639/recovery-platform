import React from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {formatAnnualPrice} from './groupOverviewRules';
import {useGroupSubscriptionPrice} from './useGroupSubscriptionPrice';
import {modal} from './styles';

type Props = {
  visible: boolean;
  message: string;
  onChangeMessage: (text: string) => void;
  onRequestClose: () => void;
  onCancel: () => void;
  onContinue: () => void;
};

export function ClaimGroupModal(props: Props) {
  const {visible, message, onChangeMessage, onRequestClose} = props;
  const canContinue = message.trim().length > 0;
  const {price} = useGroupSubscriptionPrice(visible);
  const subscriptionNote = price
    ? `An annual subscription (${formatAnnualPrice(
        price,
      )}) is required to manage this group. You'll be taken to a secure payment page next.`
    : "An annual subscription is required to manage this group. You'll see the price on the secure payment page next.";

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onRequestClose}
      testID="group-claim-modal">
      <View style={modal.overlay}>
        <View style={modal.content}>
          <Text style={modal.title}>Request Admin Access</Text>
          <Text style={modal.description}>
            As a group admin, you'll help maintain accurate meeting information
            and details for the recovery community.
          </Text>

          <Text style={styles.label}>
            Please explain your connection to this group:
          </Text>
          <TextInput
            style={styles.input}
            multiline={true}
            numberOfLines={4}
            placeholder="e.g., 'I am the group secretary' or 'I attend regularly'"
            value={message}
            onChangeText={onChangeMessage}
            testID="group-claim-message-input"
          />

          <View style={styles.subscriptionInfo}>
            <Icon name="credit-card-outline" size={20} color="#2196F3" />
            <Text style={styles.subscriptionInfoText}>{subscriptionNote}</Text>
          </View>

          <View style={modal.buttons}>
            <TouchableOpacity
              style={modal.cancelButton}
              onPress={props.onCancel}
              testID="group-claim-cancel-button">
              <Text style={modal.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[modal.submitButton, !canContinue && styles.disabled]}
              onPress={props.onContinue}
              disabled={!canContinue}
              testID="group-claim-submit-button">
              <Text style={modal.submitButtonText}>Continue to Payment</Text>
              <Icon
                name="arrow-right"
                size={18}
                color="#FFFFFF"
                style={styles.arrow}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#424242',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 4,
    padding: 12,
    fontSize: 14,
    color: '#212121',
    height: 100,
    textAlignVertical: 'top',
    marginBottom: 16,
  },
  subscriptionInfo: {
    flexDirection: 'row',
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
    alignItems: 'flex-start',
  },
  subscriptionInfoText: {
    flex: 1,
    fontSize: 13,
    color: '#1565C0',
    marginLeft: 10,
    lineHeight: 18,
  },
  disabled: {
    backgroundColor: '#BDBDBD',
  },
  arrow: {
    marginLeft: 6,
  },
});
