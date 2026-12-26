import React from 'react';
import {Modal, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {useModalInsets} from '../../../hooks/useModalInsets';

type Props = {
  visible: boolean;
  onStartTrial: () => void;
  onDismiss: () => void;
};

/** Subscription upsell bottom sheet, shown after a successful handoff. */
export function HandoffUpsellModal({visible, onStartTrial, onDismiss}: Props) {
  const modalInsets = useModalInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {}}>
      <View style={styles.upsellOverlay}>
        <View
          style={[
            styles.upsellCard,
            modalInsets.bottom > 0 && {
              paddingBottom: 40 + modalInsets.bottom,
            },
          ]}>
          <Text style={styles.upsellTitle}>
            Great work completing your handoff!
          </Text>
          <Text style={styles.upsellBody}>
            Keep it going — subscribe to unlock annual reports, trend analysis,
            and unlimited handoff history. You'll see the price before you pay.
          </Text>
          <TouchableOpacity style={styles.upsellCta} onPress={onStartTrial}>
            <Text style={styles.upsellCtaText}>Start Free Trial</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.upsellDismiss} onPress={onDismiss}>
            <Text style={styles.upsellDismissText}>Maybe Later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  upsellOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  upsellCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 24,
    paddingBottom: 40,
  },
  upsellTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#212121',
    marginBottom: 12,
  },
  upsellBody: {
    fontSize: 15,
    color: '#616161',
    lineHeight: 22,
    marginBottom: 24,
  },
  upsellCta: {
    backgroundColor: '#2196F3',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  upsellCtaText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  upsellDismiss: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  upsellDismissText: {
    fontSize: 15,
    color: '#757575',
  },
});
