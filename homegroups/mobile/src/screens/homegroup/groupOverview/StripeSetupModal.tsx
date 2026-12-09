import React from 'react';
import {
  Alert,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {modal} from './styles';

type Props = {
  visible: boolean;
  groupId: string;
  onCancel: () => void;
  onContinue: () => void;
};

const groupPageUrl = (groupId: string) =>
  `https://homegroups-app.com/groups/${groupId}`;

function Step({number, children}: {number: number; children: React.ReactNode}) {
  return (
    <View style={styles.step}>
      <Text style={styles.stepNumber}>{number}</Text>
      {children}
    </View>
  );
}

function WebsiteStep({groupId}: {groupId: string}) {
  const url = groupPageUrl(groupId);
  const copy = () => {
    Clipboard.setString(url);
    Alert.alert('Copied!', 'URL copied to clipboard');
  };
  return (
    <View style={styles.stepContent}>
      <Text style={styles.stepText}>
        When asked for your website, if you don't have one you can use your
        group's page on the Homegroups website:
      </Text>
      <View style={styles.urlRow}>
        <Text style={styles.url}>{url}</Text>
        <TouchableOpacity
          style={styles.copyButton}
          onPress={copy}
          testID="copy-group-url-button">
          <Icon name="content-copy" size={20} color="#2196F3" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Explains Stripe Connect onboarding before sending the admin to Stripe. */
export function StripeSetupModal({
  visible,
  groupId,
  onCancel,
  onContinue,
}: Props) {
  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onCancel}
      testID="stripe-setup-modal">
      <View style={modal.overlay}>
        <View style={modal.content}>
          <Text style={modal.title}>Set Up Donations</Text>
          <Text style={modal.description}>
            Enable your group to receive donations from members. You'll need to
            complete Stripe's onboarding process to securely accept payments.
            Here's what you need to know:
          </Text>

          <View style={styles.steps}>
            <Step number={1}>
              <WebsiteStep groupId={groupId} />
            </Step>
            <Step number={2}>
              <Text style={styles.stepText}>
                Complete all required information about your group
              </Text>
            </Step>
            <Step number={3}>
              <Text style={styles.stepText}>
                Add your bank account information to receive donations
              </Text>
            </Step>
          </View>

          <View style={modal.buttons}>
            <TouchableOpacity
              style={modal.cancelButton}
              onPress={onCancel}
              testID="stripe-setup-cancel-button">
              <Text style={modal.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={modal.submitButton}
              onPress={onContinue}
              testID="stripe-setup-continue-button">
              <Text style={modal.submitButtonText}>Continue Setup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  steps: {
    marginVertical: 16,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#2196F3',
    color: '#FFFFFF',
    textAlign: 'center',
    lineHeight: 24,
    marginRight: 12,
    fontSize: 14,
    fontWeight: 'bold',
  },
  stepContent: {
    flex: 1,
  },
  stepText: {
    fontSize: 14,
    color: '#424242',
    lineHeight: 20,
  },
  urlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 4,
    marginTop: 4,
    padding: 8,
  },
  url: {
    flex: 1,
    fontSize: 14,
    color: '#2196F3',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  copyButton: {
    padding: 8,
    marginLeft: 8,
  },
});
